# Fågellarm

Skickar en pushnotis till din telefon när arter du valt rapporteras på [Artportalen](https://www.artportalen.se) i områden du valt.

- Datan kommer från SLU Artdatabankens öppna API [Species Observation System](https://github.com/biodiversitydata-se/SOS), som innehåller alla observationer från Artportalen.
- `fagellarm.py` körs automatiskt ungefär var tionde minut av GitHub Actions (`.github/workflows/fagellarm.yml`). Ingen egen server behövs, och det är gratis för öppna repon.
- Notiserna skickas med [ntfy](https://ntfy.sh), en gratis app för Android och iPhone. Varje notis länkar till fyndet på Artportalen och till en karta.
- Arter och områden väljer du på sidan **larm.html** (knappen **Larm** i Fågelläten) eller direkt i `installningar.json`.

## Ställ in en gång

1. **API-nyckel från Artdatabanken.** Skapa ett konto på [api-portal.artdatabanken.se](https://api-portal.artdatabanken.se), gå till *Products*, prenumerera på **Species Observation System** och kopiera *Primary key* från din profil.
2. **Appen ntfy.** Installera ntfy i telefonen. Öppna larm.html, tryck **Slumpa** under *Koppling* för att få ett svårgissat ämnesnamn och prenumerera på det i appen (+, skriv in ämnet). Tryck **Testnotis** för att se att den kommer fram.
3. **Hemligheter på GitHub.** I repot: *Settings → Secrets and variables → Actions → New repository secret*:
   - `ARTDATABANKEN_KEY` – nyckeln från steg 1
   - `NTFY_TOPIC` – ämnet från steg 2
4. **Slå på larmet.** Arbetsflödet måste finnas på grenen `main` för att schemat ska köras. Gå sedan till *Actions → Fågellarm → Run workflow* och kryssa i *Skicka bara en testnotis* för att testa hela kedjan.
5. **Välj arter och områden** på larm.html. För att spara direkt från telefonen: skapa en [fine-grained token](https://github.com/settings/personal-access-tokens/new) med bara det här repot och *Contents: Read and write*, och klistra in den under *Koppling*. Utan token får du en text att klistra in i `installningar.json` på GitHub.

## Inställningar (`installningar.json`)

```json
{
 "max_alder_dagar": 2,
 "bevakningar": [
  {
   "namn": "Ugglor nära hemma",
   "arter": ["Lappuggla", "Slaguggla", "Strix uralensis"],
   "omraden": [
    {"typ": "kommun", "namn": "Uppsala"},
    {"typ": "cirkel", "namn": "Hemma", "lat": 59.86, "lon": 17.64, "radie_km": 15}
   ],
   "bara_sakra": true,
   "prioritet": 4
  }
 ]
}
```

| Fält | Betydelse |
|-|-|
| `arter` | Svenska eller vetenskapliga namn. Underarter räknas till arten. Tom lista betyder alla fåglar (många notiser!). |
| `omraden` | `lan`, `landskap`, `kommun` (namn som i `omraden.json`) eller `cirkel`. Flera områden betyder *något* av dem. Inga områden betyder hela Sverige. |
| `bara_sakra` | Hoppa över fynd som är markerade som osäker artbestämning. |
| `prioritet` | 3 normal, 4 hög, 5 brådskande (går igenom Stör ej om du tillåter det i ntfy). |
| `aktiv` | `false` pausar bevakningen. |
| `max_alder_dagar` | Larma bara om själva fyndet är högst så här gammalt, så att gamla anteckningar som läggs in sent inte ger notiser. |

## Bra att veta

- **Fördröjning.** Fynden når API:et en stund efter att de rapporterats på Artportalen, och GitHub skjuter ibland upp schemalagda körningar. Räkna med ungefär 10–30 minuter totalt.
- **Skyddsklassade arter** (t.ex. vissa rovfåglar vid bon) finns inte i den öppna datan och ger aldrig larm.
- Varje fynd ger bara en notis. Listan över redan aviserade fynd sparas i GitHub Actions cache.
- Högst 15 notiser per körning. Fler än så samlas i en sammanfattning.
- GitHub pausar schemalagda körningar i repon som inte haft någon aktivitet på 60 dagar. Du får då ett mejl och kan slå på det igen under *Actions*.
- Ämnesnamnet fungerar som ett lösenord: den som känner till det kan läsa dina notiser. Vill du köra en egen ntfy-server, sätt variabeln `NTFY_SERVER` (och eventuellt hemligheten `NTFY_TOKEN`).

## Köra lokalt

```sh
export ARTDATABANKEN_KEY=... NTFY_TOPIC=...
python3 larm/fagellarm.py --torrkorning --minuter 120   # visa vad som skulle ha skickats de senaste två timmarna
python3 larm/fagellarm.py --testnotis
```
