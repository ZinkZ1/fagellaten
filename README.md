# Fågelläten

Sök fåglar på svenska och lyssna på de bästa sång- och lockinspelningarna från [xeno-canto](https://xeno-canto.org). Spara favoritläten i egna listor.

- Svenska namn översätts till latin och söks med `gen:` och `sp:` i xeno-cantos API v3.
- Hämtar inspelningar med kvalitet A och fyller på med B vid behov. Nordiska inspelningar och inspelningar med få bakgrundsarter visas först.
- Favoritlistor sparas i webbläsaren och kan exporteras och importeras som JSON.
- Kan installeras på hemskärmen (PWA).

Appen kräver en gratis API-nyckel från xeno-canto. Ange den under **Nyckel** i appen. Nyckeln sparas bara i din webbläsare och finns inte i den här koden.

Inspelningarna tillhör respektive inspelare under angiven Creative Commons-licens.

## Fågelnamn

`arter.txt` innehåller svenska namn på omkring 6 500 arter. Den bygger på BirdNET-Analyzers svenska artlista ([birdnet-team/BirdNET-Analyzer](https://github.com/birdnet-team/BirdNET-Analyzer), Cornell Lab of Ornithology och Chemnitz University of Technology) under licensen [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Den är kompletterad med alternativa namn och en markering för arter som förekommer i Sverige och Europa. Den bearbetade listan delas under samma licens.

## Sträckprognos för Örskär

Fliken **Prognos** sätter ett betyg 0–100 på de kommande sju dagarna för fågelskådning på Örskär. Den hämtar väder för Örskär och för platser längs sträckvägarna från [Open-Meteo](https://open-meteo.com) (CC BY 4.0, ingen nyckel behövs). Reglerna och alla gränser finns i `strack.js`.

- **Mars–april:** vind från syd till sydväst, högst 10 m/s, och värmeinbrott, som ger mest poäng första dagen. Molnigt väder ger plus. Klart och soligt ger avdrag som växer med varje klar dag i rad, eftersom fåglarna då går för högt. Dimma ger avdrag.
- **Maj–juni:** vind från syd, helst sydost, högst 10 m/s, och varmluft. Lätt regn kl 02–06 ger plus eftersom det kan ge nedfall. Samma regler för moln och dimma som i mars–april.
- **Mitten av augusti–november:** flera dygn i rad med ostlig vind över Finland och Baltikum och bra väder för att lyfta där. Nattregn som slutar på morgonen eller vind som mojnar ger plus. Det ska vara svag vind på Örskär under förmiddagen.

Utanför säsongerna visas reglerna för nästa säsong som förhandsvisning. Säsongen kan också väljas i menyn.
