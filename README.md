# Fågelläten

Sök fåglar på svenska och lyssna på de bästa sång- och lockinspelningarna från [xeno-canto](https://xeno-canto.org). Spara favoritläten i egna listor.

- Svenska namn översätts till latin och söks med `gen:` och `sp:` i xeno-cantos API v3.
- Hämtar inspelningar med kvalitet A och fyller på med B vid behov, oavsett land. De rangordnas efter ljudkvalitet: betyg, få bakgrundsarter, hög samplingsfrekvens och lagom längd.
- Favoritlistor sparas i webbläsaren och kan exporteras och importeras som JSON.
- Egna inspelningar kan läggas till i listorna. Ljudfilerna sparas bara i webbläsarens lagring (IndexedDB) på den egna enheten och laddas aldrig upp, så andra användare av appen ser dem inte. De kan tas med i en export för att flytta dem till en annan enhet.
- Listor kan sparas offline, så att lätena kan spelas utan internet.
- Kan installeras på hemskärmen (PWA).

Appen kräver en gratis API-nyckel från xeno-canto. Ange den under **Nyckel** i appen. Nyckeln sparas bara i din webbläsare och finns inte i den här koden.

Inspelningarna tillhör respektive inspelare under angiven Creative Commons-licens.

## Fågelnamn

`arter.txt` innehåller svenska namn på omkring 6 500 arter. Den bygger på BirdNET-Analyzers svenska artlista ([birdnet-team/BirdNET-Analyzer](https://github.com/birdnet-team/BirdNET-Analyzer), Cornell Lab of Ornithology och Chemnitz University of Technology) under licensen [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Den är kompletterad med alternativa namn och en markering för arter som förekommer i Sverige och Europa. Den bearbetade listan delas under samma licens.
