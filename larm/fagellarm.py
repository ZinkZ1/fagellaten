#!/usr/bin/env python3
"""Fågellarm: hämtar nya fågelobservationer från Artportalen och skickar pushnotiser.

Data hämtas från SLU Artdatabankens öppna API (Species Observation System, SOS), som
innehåller alla observationer från Artportalen. Notiserna skickas via ntfy
(https://ntfy.sh), som har en gratis app för Android och iPhone.

Körs normalt av GitHub Actions var tionde minut (.github/workflows/fagellarm.yml),
men fungerar lika bra från en vanlig dator:

    export ARTDATABANKEN_KEY=...   # prenumerationsnyckel från api-portal.artdatabanken.se
    export NTFY_TOPIC=...          # ditt hemliga ämne i ntfy-appen
    python3 larm/fagellarm.py               # en körning
    python3 larm/fagellarm.py --torrkorning # skriv ut i stället för att skicka
    python3 larm/fagellarm.py --testnotis   # skicka en testnotis och avsluta

Inställningar (arter och områden) läses från larm/installningar.json.
Bara Pythons standardbibliotek används.
"""

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

HAR = Path(__file__).resolve().parent
ROT = HAR.parent
SOS_URL = "https://api.artdatabanken.se/species-observation-system/v1/Observations/Search"
FAGLAR_TAXON_ID = 4000104  # klassen Aves i Dyntaxa
TA = 1000                  # största sidstorleken API:et tillåter
OMRADESTYPER = {"lan": "County", "landskap": "Province", "kommun": "Municipality"}
FALT = [
    "occurrence.occurrenceId", "occurrence.url", "occurrence.individualCount",
    "occurrence.organismQuantity", "occurrence.recordedBy", "occurrence.reportedBy",
    "occurrence.activity", "occurrence.occurrenceRemarks", "occurrence.occurrenceStatus",
    "event.startDate", "event.endDate",
    "identification.uncertainIdentification", "identification.verified",
    "location.locality", "location.municipality", "location.province",
    "location.decimalLatitude", "location.decimalLongitude",
    "taxon.id", "taxon.vernacularName", "taxon.scientificName", "modified",
]
SPARA_SEDDA_DAGAR = 4      # hur länge redan aviserade observationer kommer ihåg
OVERLAPP_MINUTER = 60      # Artportalens data når API:et med viss fördröjning
MAX_NOTISER_PER_KORNING = 15


def logg(*a):
    print(*a, file=sys.stderr, flush=True)


# ---------------------------------------------------------------- inställningar

def las_json(p, standard=None):
    try:
        return json.loads(Path(p).read_text(encoding="utf-8"))
    except FileNotFoundError:
        if standard is not None:
            return standard
        raise


def las_artlista():
    """Svenskt namn -> vetenskapligt namn, från appens arter.txt."""
    namn = {}
    for rad in (ROT / "arter.txt").read_text(encoding="utf-8").splitlines():
        if not rad or rad.startswith("#"):
            continue
        delar = rad.split("|")
        if len(delar) >= 2:
            namn.setdefault(delar[0].strip().lower(), delar[1].strip())
    return namn


def las_omraden():
    data = las_json(HAR / "omraden.json")
    uppslag = {}
    for typ, grupp in data.items():
        for o in grupp["omraden"]:
            uppslag[(typ, o["namn"].lower())] = o["id"]
    return uppslag


def omrade_till_filter(o, uppslag):
    """Gör om ett område i inställningarna till SOS-API:ets geografiska filter."""
    typ = (o.get("typ") or "").lower()
    if typ == "cirkel":
        lat, lon = float(o["lat"]), float(o["lon"])
        radie = float(o.get("radie_km", 10))
        return (
            {"geometries": [{"type": "point", "coordinates": [lon, lat]}],
             "maxDistanceFromPoint": int(radie * 1000),
             "considerObservationAccuracy": True},
            o.get("namn") or f"{radie:g} km runt {lat:.3f}, {lon:.3f}",
        )
    if typ in OMRADESTYPER:
        fid = str(o.get("id") or uppslag.get((typ, str(o.get("namn", "")).lower()), ""))
        if not fid:
            raise SystemExit(f"Okänt område i inställningarna: {typ} {o.get('namn')!r}. "
                             f"Se larm/omraden.json för giltiga namn.")
        return ({"areas": [{"areaType": OMRADESTYPER[typ], "featureId": fid}]},
                o.get("namn") or fid)
    raise SystemExit(f"Okänd områdestyp {typ!r}. Använd lan, landskap, kommun eller cirkel.")


def bygg_bevakningar(inst):
    artlista = las_artlista()
    vetenskapliga = {v.lower() for v in artlista.values()}
    uppslag = las_omraden()
    bevakningar = []
    for i, b in enumerate(inst.get("bevakningar", []), 1):
        if b.get("aktiv") is False:
            continue
        sv, lat = set(), set()
        for art in b.get("arter", []):
            a = " ".join(art.strip().lower().split())
            if not a:
                continue
            if a in vetenskapliga:
                lat.add(a)  # angiven med vetenskapligt namn
            else:
                sv.add(a)
                if a in artlista:
                    lat.add(" ".join(artlista[a].lower().split()[:2]))
        omraden = [omrade_till_filter(o, uppslag) for o in b.get("omraden", [])] or [(None, "hela Sverige")]
        bevakningar.append({
            "namn": b.get("namn") or f"Bevakning {i}",
            "alla_arter": not b.get("arter"),
            "sv": sv, "lat": lat,
            "omraden": omraden,
            "bara_sakra": bool(b.get("bara_sakra", inst.get("bara_sakra", False))),
            "prioritet": int(b.get("prioritet", 4)),
        })
    if not bevakningar:
        raise SystemExit("Inga aktiva bevakningar i larm/installningar.json.")
    return bevakningar


def art_matchar(bev, obs):
    if bev["alla_arter"]:
        return True
    t = obs.get("taxon") or {}
    sv = (t.get("vernacularName") or "").strip().lower()
    vet = " ".join((t.get("scientificName") or "").lower().split()[:2])  # underarter räknas till arten
    return sv in bev["sv"] or vet in bev["lat"]


# ---------------------------------------------------------------- API

def hamta(filter_, nyckel):
    """Hämtar alla sidor för ett filter."""
    poster, skip = [], 0
    while True:
        url = f"{SOS_URL}?skip={skip}&take={TA}&translationCultureCode=sv-SE"
        req = urllib.request.Request(url, data=json.dumps(filter_).encode(), method="POST", headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Ocp-Apim-Subscription-Key": nyckel,
            "User-Agent": "fagellarm",
        })
        for forsok in range(4):
            try:
                with urllib.request.urlopen(req, timeout=60) as svar:
                    data = json.load(svar)
                break
            except urllib.error.HTTPError as e:
                text = e.read().decode(errors="replace")[:500]
                if e.code in (429, 500, 502, 503, 504) and forsok < 3:
                    time.sleep(5 * (forsok + 1))
                    continue
                if e.code in (401, 403):
                    raise SystemExit(f"Artdatabanken nekade anropet ({e.code}). Kontrollera ARTDATABANKEN_KEY. {text}")
                raise SystemExit(f"Fel från Artdatabanken ({e.code}): {text}")
            except (urllib.error.URLError, TimeoutError) as e:
                if forsok < 3:
                    time.sleep(5 * (forsok + 1))
                    continue
                raise SystemExit(f"Kunde inte nå Artdatabanken: {e}")
        sida = data.get("records") or []
        poster += sida
        skip += len(sida)
        if not sida or skip >= int(data.get("totalCount") or 0) or skip >= 10000:
            return poster


def sok_filter(fran, till, geo):
    f = {
        "taxon": {"ids": [FAGLAR_TAXON_ID], "includeUnderlyingTaxa": True},
        "modifiedDate": {"from": fran.isoformat(), "to": till.isoformat()},
        "occurrenceStatus": "present",
        "notRecoveredFilter": "DontIncludeNotRecovered",
        "output": {"fields": FALT},
    }
    if geo:
        f["geographics"] = geo
    return f


# ---------------------------------------------------------------- notiser

def tolka_tid(s):
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None


def notis(obs, bev):
    t = obs.get("taxon") or {}
    oc = obs.get("occurrence") or {}
    loc = obs.get("location") or {}
    ev = obs.get("event") or {}
    art = (t.get("vernacularName") or t.get("scientificName") or "Okänd art")
    art = art[:1].upper() + art[1:]
    plats = loc.get("locality") or ""
    kommun = (loc.get("municipality") or {}).get("name") or ""
    titel = art + (f" – {plats}" if plats else f" – {kommun}" if kommun else "")

    rader = []
    antal = oc.get("individualCount") or oc.get("organismQuantity")
    aktivitet = (oc.get("activity") or {}).get("value")
    detaljer = ", ".join(x for x in [f"{antal} ex" if antal else "", aktivitet or ""] if x)
    if detaljer:
        rader.append(detaljer[:1].upper() + detaljer[1:])
    ort = ", ".join(x for x in [kommun, (loc.get("province") or {}).get("name")] if x)
    if ort:
        rader.append(ort)
    start = tolka_tid(ev.get("startDate"))
    vem = oc.get("recordedBy") or oc.get("reportedBy")
    lokal = start.astimezone(SVENSK_TID) if start else None
    nar = f"{lokal.day}/{lokal.month} {lokal:%H:%M}" if lokal else ""
    if nar or vem:
        rader.append(" · ".join(x for x in [nar, vem] if x))
    if (obs.get("identification") or {}).get("uncertainIdentification"):
        rader.append("Osäker artbestämning")
    if oc.get("occurrenceRemarks"):
        rader.append(oc["occurrenceRemarks"][:200])
    rader.append(f"Bevakning: {bev['namn']}")

    url = (oc.get("url") or "").replace("http://", "https://")
    lat, lon = loc.get("decimalLatitude"), loc.get("decimalLongitude")
    knappar = []
    if url:
        knappar.append({"action": "view", "label": "Artportalen", "url": url})
    if lat is not None and lon is not None:
        knappar.append({"action": "view", "label": "Karta",
                        "url": f"https://www.google.com/maps/search/?api=1&query={lat},{lon}"})
    return {"title": titel, "message": "\n".join(rader), "click": url or None,
            "tags": ["bird"], "priority": bev["prioritet"], "actions": knappar}


def skicka(meddelande, torr=False):
    if torr:
        print(f"\n== {meddelande['title']}\n{meddelande['message']}\n{meddelande.get('click') or ''}")
        return
    topic = os.environ.get("NTFY_TOPIC", "").strip()
    if not topic:
        raise SystemExit("NTFY_TOPIC saknas.")
    server = os.environ.get("NTFY_SERVER", "https://ntfy.sh").rstrip("/")
    kropp = {k: v for k, v in {**meddelande, "topic": topic}.items() if v not in (None, [], "")}
    huvud = {"Content-Type": "application/json"}
    if os.environ.get("NTFY_TOKEN"):
        huvud["Authorization"] = "Bearer " + os.environ["NTFY_TOKEN"]
    req = urllib.request.Request(server, data=json.dumps(kropp).encode(), headers=huvud, method="POST")
    for forsok in range(3):
        try:
            urllib.request.urlopen(req, timeout=30).read()
            return
        except (urllib.error.URLError, TimeoutError) as e:
            if forsok == 2:
                raise SystemExit(f"Kunde inte skicka notis till {server}: {e}")
            time.sleep(3)


# ---------------------------------------------------------------- huvudprogram

try:
    from zoneinfo import ZoneInfo
    SVENSK_TID = ZoneInfo("Europe/Stockholm")
except Exception:  # pragma: no cover
    SVENSK_TID = timezone(timedelta(hours=1))


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--installningar", default=str(HAR / "installningar.json"))
    p.add_argument("--tillstand", default=str(HAR / ".tillstand" / "tillstand.json"),
                   help="fil som minns vilka observationer som redan aviserats")
    p.add_argument("--torrkorning", action="store_true", help="skriv ut notiserna i stället för att skicka dem")
    p.add_argument("--testnotis", action="store_true", help="skicka en testnotis och avsluta")
    p.add_argument("--minuter", type=int, help="titta så här många minuter bakåt (annars sedan förra körningen)")
    a = p.parse_args()

    if a.testnotis:
        skicka({"title": "Fågellarm fungerar 🐦", "tags": ["bird"], "priority": 3,
                "message": "Det här är en testnotis. Du får notiser här när dina arter rapporteras på Artportalen."},
               a.torrkorning)
        logg("Testnotis skickad.")
        return

    nyckel = os.environ.get("ARTDATABANKEN_KEY", "").strip()
    if not nyckel:
        raise SystemExit("ARTDATABANKEN_KEY saknas. Skaffa en nyckel på https://api-portal.artdatabanken.se")

    inst = las_json(a.installningar)
    bevakningar = bygg_bevakningar(inst)
    max_alder = timedelta(days=float(inst.get("max_alder_dagar", 2)))

    tillstand = las_json(a.tillstand, {})
    nu = datetime.now(timezone.utc).replace(microsecond=0)
    sedda = {k: v for k, v in tillstand.get("sedda", {}).items()
             if (tolka_tid(v) or nu) > nu - timedelta(days=SPARA_SEDDA_DAGAR)}
    if a.minuter:
        fran = nu - timedelta(minutes=a.minuter)
    elif tolka_tid(tillstand.get("senast")):
        # Lite överlapp bakåt, men aldrig längre än de sedda observationerna kommer ihåg
        fran = tolka_tid(tillstand["senast"]) - timedelta(minutes=OVERLAPP_MINUTER)
        fran = max(fran, nu - timedelta(days=SPARA_SEDDA_DAGAR - 1))
    else:
        fran = nu - timedelta(minutes=OVERLAPP_MINUTER)
    logg(f"Söker observationer ändrade {fran.astimezone(SVENSK_TID):%Y-%m-%d %H:%M} – {nu.astimezone(SVENSK_TID):%H:%M}")

    traffar = []  # (obs, bevakning)
    cache = {}
    for bev in bevakningar:
        for geo, omradesnamn in bev["omraden"]:
            nyckel_geo = json.dumps(geo, sort_keys=True)
            if nyckel_geo not in cache:
                cache[nyckel_geo] = hamta(sok_filter(fran, nu, geo), nyckel)
            poster = cache[nyckel_geo]
            antal = 0
            for obs in poster:
                if not art_matchar(bev, obs):
                    continue
                if bev["bara_sakra"] and (obs.get("identification") or {}).get("uncertainIdentification"):
                    continue
                start = tolka_tid((obs.get("event") or {}).get("startDate"))
                if start and start < nu - max_alder:
                    continue  # gammal observation som just lagts in eller ändrats
                traffar.append((obs, bev))
                antal += 1
            logg(f"  {bev['namn']} / {omradesnamn}: {len(poster)} fågelobs, {antal} träffar")

    nya, unika = [], set()
    for obs, bev in traffar:
        oid = (obs.get("occurrence") or {}).get("occurrenceId")
        if not oid or oid in sedda or oid in unika:
            continue
        unika.add(oid)
        nya.append((obs, bev))
    nya.sort(key=lambda x: (x[0].get("event") or {}).get("startDate") or "")

    for obs, bev in nya[:MAX_NOTISER_PER_KORNING]:
        skicka(notis(obs, bev), a.torrkorning)
    if len(nya) > MAX_NOTISER_PER_KORNING:
        rest = nya[MAX_NOTISER_PER_KORNING:]
        arter = sorted({((o.get("taxon") or {}).get("vernacularName") or "?") for o, _ in rest})
        skicka({"title": f"{len(rest)} observationer till", "tags": ["bird"], "priority": 3,
                "message": ", ".join(arter)[:900], "click": "https://www.artportalen.se/ViewSighting/SearchSighting"},
               a.torrkorning)
    logg(f"{len(nya)} nya notiser.")

    if not a.torrkorning:
        for obs, _ in nya:
            sedda[obs["occurrence"]["occurrenceId"]] = nu.isoformat()
        Path(a.tillstand).parent.mkdir(parents=True, exist_ok=True)
        Path(a.tillstand).write_text(json.dumps({"senast": nu.isoformat(), "sedda": sedda}, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
