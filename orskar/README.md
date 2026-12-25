# Fågelväder Örskär

En egen app med sträckprognos för fågelskådning på Örskär. Den sätter ett betyg 0–100 på de kommande sju dagarna. Väder för Örskär och för platser längs sträckvägarna hämtas från [Open-Meteo](https://open-meteo.com) (CC BY 4.0, ingen nyckel behövs). Reglerna och alla gränser finns högst upp i `strack.js`.

Appen ligger på `zinkz1.github.io/fagellaten/orskar/` när den finns på `main`. Öppna länken på mobilen och lägg den på hemskärmen.

- **Mars–april:** vind från syd till sydväst, högst 10 m/s, och värmeinbrott, som ger mest poäng första dagen. Molnigt väder ger plus. Klart och soligt ger avdrag som växer med varje klar dag i rad, eftersom fåglarna då går för högt. Dimma ger avdrag.
- **Maj–juni:** vind från syd, helst sydost, högst 10 m/s, och varmluft. Lätt regn kl 02–06 ger plus eftersom det kan ge nedfall. Samma regler för moln och dimma som i mars–april.
- **Mitten av augusti–november:** flera dygn i rad med ostlig vind över Finland och Baltikum och bra väder för att lyfta där. Nattregn som slutar på morgonen eller vind som mojnar ger plus. Det ska vara svag vind på Örskär under förmiddagen.

Utanför säsongerna visas reglerna för nästa säsong som förhandsvisning. Säsongen kan också väljas i menyn.
