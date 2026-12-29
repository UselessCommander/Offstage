# Sufflør

Lokal præsentationsapp, hvor slides er HTML. Når du trykker **Præsentér**, slår den skærmdublering fra, viser slides på den eksterne skærm og noter på din egen. Når du stopper, kommer dubleringen tilbage.

## Kom i gang

1. Installér [Node 22](https://nodejs.org) og [Rust](https://rustup.rs).
   - **Mac:** kør også `xcode-select --install`.
   - **Windows:** vælg "Desktop development with C++" i Visual Studio Build Tools.
2. Kør i denne mappe:

```
npm install
npm run tauri dev
```

Første start tager nogle minutter, fordi Rust skal bygge det hele. Den færdige app laves med `npm run tauri build` og ender i `src-tauri/target/release/bundle`.

Du kan også lægge projektet på GitHub. Så bygger `.github/workflows/build.yml` en .dmg og en Windows-installer, som du henter under Actions. Appen er ikke signeret, så Mac og Windows advarer, første gang den åbnes.

## Test med en rigtig skærm

Skærmskiftet er ikke afprøvet på en fysisk skærm endnu. Start med **Skærme** i toppen: Udvid og derefter Gendan.

- [ ] Dublering slået til: Præsentér viser slides ude og noter hos dig
- [ ] Esc giver dubleringen tilbage
- [ ] Skærmene var allerede udvidet: opsætningen er uændret bagefter
- [ ] Kun én skærm: slides i fuld skærm, og N viser noter
- [ ] Kablet trækkes ud: noter, slide og ur bliver stående
- [ ] Kablet sættes i igen: slides kommer tilbage på den eksterne skærm
- [ ] Byt skærme
- [ ] Slides fylder hele den eksterne skærm uden menulinje eller proceslinje, og opløsningen er skarp
- [ ] Skærme med forskellig skalering, fx 150 % og 100 %
- [ ] Clicker
- [ ] Appen tvangslukkes under en præsentation (Mac: dubleringen kommer selv igen. Windows: appen tilbyder det ved næste start)
- [ ] AirPlay eller Miracast, hvis du bruger det

## Taster under præsentation

| Tast | Gør |
| --- | --- |
| Pile, mellemrum, PageUp/PageDown | Skift slide |
| Home / End | Første / sidste slide |
| B eller . | Sort skærm |
| N | Noter til og fra på én skærm |
| Esc | Stop |

I editoren: F5 eller Cmd/Ctrl+Enter præsenterer, Alt+pil flytter et slide.

## HTML

- Hver yderste `<section>` bliver et slide på 1920 × 1080. Uden `<section>` bruges `.slide`, og ellers bliver hele siden ét slide.
- `<aside class="notes">` bliver til talenoter.
- Relative billeder, skrifttyper, CSS, JavaScript, lyd og video kopieres med, når du vælger en fil. Andre filtyper springes over, så fremmed HTML ikke kan få fat i private filer.
- Slides kører isoleret og kan ikke nå appen eller hinanden.

## Begrænsninger i v1

- Klik inde i et slide sker kun i det vindue, du klikker i. Dine klik på noteskærmen vises altså ikke for publikum.
- Det næste slide indlæses på forhånd. CSS-animationer starter forfra, når det vises, men animationer styret af JavaScript kan være begyndt.
- Der er endnu ingen træk-og-slip-redigering, skabeloner eller PDF-eksport.

## Koden

- `src-tauri/src/display/`: skærmskift, én fil pr. system
- `src-tauri/src/present.rs`: præsentationens tilstand, vinduer og kabelovervågning
- `src-tauri/src/html.rs`: HTML til slides
- `src-tauri/src/deck.rs`: .deck-formatet
- `src-tauri/src/protocol.rs`: serverer slides til de isolerede iframes
- `src/`: brugerfladen i React
