# Offstage

Lokal præsentationsapp, hvor slides er HTML. Når du trykker **Præsentér**, slår den skærmdublering fra, viser slides på den eksterne skærm og noter på din egen. Når du stopper, kommer dubleringen tilbage.

## Installér

**Har du fået en installationsfil,** så dobbeltklik på den, og følg guiden. `.pkg` er til Mac, og `.exe` er til Windows.

**Vil du selv lave installationsfilen,** så gør det på den slags computer, den er til:

1. Installér [Node 22](https://nodejs.org) og [Rust](https://rustup.rs).
   - **Mac:** kør også `xcode-select --install`.
   - **Windows:** vælg "Desktop development with C++" i Visual Studio Build Tools.
2. Kør i denne mappe:

```
npm install
npm run installer
```

Filen ender i mappen `Installation` sammen med en kort vejledning til modtageren. På Mac åbner guiden af sig selv bagefter. Installationen erstatter en ældre version, men rører ikke præsentationer, skabeloner eller datasæt.

Appen er ikke registreret hos Apple og Microsoft, så modtagerne får en advarsel, første gang de åbner filen. Vejledningen viser, hvad de skal trykke på. På Mac forsvinder advarslen med et Apple Developer-medlemskab: signér appen som beskrevet i [Tauris vejledning](https://v2.tauri.app/distribute/sign/macos/), og sæt `OFFSTAGE_INSTALLER_IDENTITY` til dit "Developer ID Installer"-certifikat.

## Udgiv en ny version

1. Hæv versionen i `src-tauri/tauri.conf.json`, `package.json` og `src-tauri/Cargo.toml`.
2. Skriv, hvad der er nyt, i et afsnit med samme nummer i `NYHEDER.md`.
3. Læg det på `main`.

GitHub bygger så Mac- og Windows-filen og udgiver dem under Releases. Er versionen den samme som før, bliver der bygget, men ikke udgivet.

Offstage spørger GitHub om den nyeste version, når appen åbner. Det kan slås fra nederst på startsiden. Filen bliver hentet fra Releases i det her repo og kontrolleret mod GitHubs kontrolsum. Offstage henter den i baggrunden, skifter sig selv ud, genstarter og åbner samme præsentation igen. Installationsguiden åbner kun, hvis det ikke kan lade sig gøre, fx hvis appen kører fra et andet sted end mappen Programmer. Repoet skal være offentligt, for ellers kan appen ikke se udgivelserne.

Til udvikling: `npm run tauri dev`.

## Test med en rigtig skærm

Dublering er afprøvet på en Mac. Resten af listen mangler. Start med **Afprøv skærmene** i menuen ved Præsentér: Udvid og derefter Gendan.

- [x] Dublering slået til: Præsentér viser slides ude og noter hos dig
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
- [x] Kollab på samme wi-fi
- [x] Kollab med hver sit internet, fx den ene på mobilens hotspot
- [ ] Eksport til PDF og PNG: skarpe billeder, og teksten kan søges frem
- [ ] Prototype: åbn, klik og skriv fra din egen skærm, og Esc tilbage
- [ ] Opdatering inde fra appen på Mac og Windows
- [ ] Installationsguiden, og dobbeltklik på en .deck-fil
- [ ] AI: Claude eller Cursor kan lave et slide og få et billede af det
- [ ] Klik ad gangen, animationer og Glid på den eksterne skærm
- [ ] Et importeret oplæg med egen kode
- [ ] Mobilen som fjernbetjening på samme wi-fi, og computerens spørgsmål om forbindelser
- [ ] PowerPoint-filen åbnet i rigtig PowerPoint og Keynote
- [ ] AirPlay eller Miracast, hvis du bruger det

## Sådan er den delt op

- **Menuen til venstre** har det, du bygger med: Slides, Indsæt, Stil, Lag, Kommentarer og AI. Alt, der kan sættes på et slide, ligger under **Indsæt**. Klik på det åbne punkt igen for at folde panelet ind.
- **Højre side** handler om det, du har valgt, delt i Udseende, Placering og Animation. Er intet valgt, viser den slidets indstillinger.
- **Fil** har åbn, gem, import, eksport, skabeloner og tidligere udgaver.
- **Pilen ved Præsentér** har start fra begyndelsen, kun én skærm, mobilen som fjernbetjening og afprøvning af skærmene.

## Startside og skabeloner

Offstage åbner på startsiden. Klik på logoet øverst til venstre for at komme tilbage til den.

- **Skabeloner:** Scenen, Avis, Blok og Rolig følger med. Åbn en præsentation, og vælg **Fil → Gem som skabelon** for at lave din egen. Den tager slides, billeder, skrifttyper og noter med.
- Gemmer du med et navn, der allerede findes, bliver den gamle skabelon erstattet.
- **Seneste** viser de filer, du har åbnet eller gemt. Stjernen lægger en fil under **Favoritter**. **Fjern** sletter kun linjen på listen, ikke filen.
- Skabeloner og listen ligger lokalt på din computer og bliver ikke delt i Kollab.

## Taster under præsentation

| Tast | Gør |
| --- | --- |
| Pile, mellemrum, PageUp/PageDown | Skift slide |
| Home / End | Første / sidste slide |
| Pil op og ned på en side, der kan scrolles | Scroller på begge skærme. Skift slide med pil højre eller PageDown |
| B eller . | Sort skærm |
| O | Oversigt. Klik på et slide, eller skriv nummeret og tryk Enter |
| L | Laser |
| Z | Zoom. Klik for at zoome ind, rul for mere, og klik igen for at zoome ud |
| P | Åbn prototypen på slidet |
| N | Noter til og fra på én skærm |
| Esc | Stop |

## Øv dit oplæg

Tryk på pilen ved **Præsentér**, og vælg **Øv dit oplæg**. Så er din egen visning med noter og ur på skærmen, og skærmopsætningen bliver ikke rørt. **Øv med den store skærm** er som en rigtig præsentation, bare med tidtagning.

- Hvert slide får sin egen tid. Går du tilbage til et slide, bliver tiden lagt til. **Pause** stopper begge ure, og **Begynd øvelsen forfra** nulstiller det hele.
- Bagefter vises tiden pr. slide og forskellen fra den seneste øvelse, der blev gjort færdig. Find dem igen under **Se dine øvelser**.
- De 60 seneste øvelser ligger på computeren og ikke i filen. Øvelser under 5 sekunder tæller ikke.
- Prototyper og hjemmesider åbner kun, når den store skærm er med.

## Klik, overgange og tid

- Vælg noget på slidet, og vælg under **Animation → Hvornår**, om det kommer med slidet eller ved et klik. Lister, tabeller og diagrammer kan vises ét punkt ad gangen. **Afspil** viser det, som publikum ser det.
- Klik på baggrunden for at vælge slidets **Overgang**. **Glid** finder det, der går igen på forrige slide: samme tekst, samme billede eller samme plads i HTML'en.
- **Varighed** samme sted får uret til at tælle ned. Det kan også ændres under præsentationen.
- I HTML hedder det `data-step="1"` og `data-parts`.

## Animationer

- Vælg noget, og åbn fanen **Animation**. Det kan bl.a. tone frem, flyve ind, hoppe, dreje eller blive tegnet frem, med retning, tid og ventetid. Under **Hele tiden** kan det pulsere, svæve, ryste, dreje rundt eller blinke.
- Er intet valgt, viser højre side alle animationer på slidet i rækkefølge. **Vis dem alle** afspiller dem i editoren.
- I HTML hedder det `data-enter` (`fade`, `fly`, `slide`, `zoom`, `shrink`, `bounce`, `spin`, `flip`, `wipe`, `blur`), `data-from` (`left`, `right`, `top`, `bottom`), `data-time` og `data-wait` i sekunder og `data-loop` (`pulse`, `float`, `shake`, `spin`, `blink`).
- PDF, PNG og PowerPoint viser slidet, som det ser ud til sidst.

## Margen

Slå den til med rammen over slidet, eller når intet er valgt i højre side. Så stopper det, du flytter, skalerer og sætter ind, ved margenen på alle slides. Hold Cmd/Ctrl nede for at trække forbi den. Det, der er større end pladsen, fx en baggrund, bliver ikke holdt tilbage. **Ryk ind** flytter det, der allerede ligger udenfor, men ikke flader, der går helt ud til kanten.

## Mobil som fjernbetjening

Tryk **Mobil** på din egen skærm, eller vælg den ved pilen på Præsentér, og scan koden. Siden ligger på din computer og kan kun nås på det samme netværk med adressen i koden. Forbindelsen er ikke krypteret, så andre på et åbent netværk kan i princippet læse med i noterne. Telefonen kan skifte slide, pege og læse noter, og ikke andet.

I editoren: F5 eller Cmd/Ctrl+Enter præsenterer, Alt+pil flytter et slide.

## Redigering

- Klik vælger hele gruppen eller kortet, dobbeltklik går ind i det og skriver, og træk flytter. Højreklik viser resten. Skift+klik vælger flere, og træk på baggrunden vælger med en ramme.
- Hjørnerne på tekst ændrer skriftstørrelsen. Siderne ændrer kun bredden.
- På billeder beholder hjørnerne proportionerne, og siderne beskærer.
- Hold Cmd/Ctrl nede for at slå hjælpelinjer fra, Alt for at trække en kopi og Skift for at låse retningen.
- Et element, der flyttes ud af et layout, beholder sin plads, så resten ikke hopper.
- Oplæggets egne scripts kører kun under **Afspil** og præsentation, ikke i **Redigér**.

| Tast | Gør |
| --- | --- |
| Cmd/Ctrl+Z, Skift+Cmd/Ctrl+Z | Fortryd, gentag |
| Cmd/Ctrl+C, X, V, D | Kopiér, klip, sæt ind, dublér |
| Cmd/Ctrl+G, Skift+Cmd/Ctrl+G | Gruppér, opløs |
| Cmd/Ctrl+L, Skift+Cmd/Ctrl+L | Lås position eller lås op, lås helt |
| Cmd/Ctrl+] og [ | Frem og tilbage. Med Skift: helt forrest og bagerst |
| Pile, Skift+pile | Flyt 1 eller 10 pixels |
| Esc | Vælg boksen udenom |

## Arbejdet på slidet

- **Zoom:** knapperne under slidet, Ctrl/⌘ og musehjulet, eller to fingre på pladen. Hold mellemrum nede for at flytte udsnittet, og tryk Ctrl/⌘+0 for at passe det ind igen.
- **Flere slides:** vælg med Shift eller Ctrl/⌘ i listen, og flyt, kopiér, skjul eller slet dem samlet. Kopierede slides kan sættes ind i en anden præsentation.
- **Beskæring:** dobbeltklik på et billede. Billedet ligger i en ramme (`data-crop`) med mål i procent, så hele billedet altid kan hentes frem igen.
- **Links:** Ctrl/⌘+K. Ord bliver til `<a>`, og hele elementer får `data-link`. `#slide-<id>` går til et andet slide.
- **Bund:** tekst, dato og nummer ligger på præsentationen og ikke i slidets HTML (`foot.js`).
- **Lyd og video:** `data-autoplay` starter, når slidet vises, og ikke når det bliver indlæst.

## Stavekontrol

Offstage har sin egen, så den virker ens på Mac og Windows og uden internet. Ord skal findes i enten den danske, den amerikanske eller den britiske ordbog. Ord, du selv lægger ind, ligger i `ordbog.txt` i appens mappe. Den slås til og fra i **Fil**.

Ordbøgerne ligger i `src-tauri/dictionaries/` med deres licenser: dansk fra [Stavekontrolden](http://www.stavekontrolden.dk) (GPL 2.0, LGPL 2.1 eller MPL 1.1) og engelsk fra [SCOWL](http://wordlist.aspell.net). De læses med [spellbook](https://github.com/helix-editor/spellbook).

## Kode

- **Kodeelementer:** Indsæt → Kode og snippets. HTML, CSS og JavaScript kører i en isoleret iframe (`srcdoc`, `sandbox="allow-scripts"`), starter forfra, når slidet vises, og stopper, når det forlades.
- **Kode på et element:** fanen Kode i højre side. Koden får en kopi af elementet i variablen `element` og kører kun, mens der præsenteres. Fejler den, bliver elementet vist, som det er.
- Præsentationens stil kan bruges: `--bg`, `--text`, `--accent`, `--accent-2`, `--accent-3`, `--font-heading`, `--font-body`.
- **Snippets** ligger i appens egen mappe og kan deles som en `.snippets`-fil.
- Kode, der ikke er skrevet eller godkendt på computeren, kører først, når du har sagt ja.

## Stil, ikoner og tabeller

- **Indsæt** har former, ikoner, opstillinger og tabeller. Ikonerne er fra [Lucide](https://lucide.dev) (ISC-licens) og ligger i appen.
- Dobbeltklik på en form eller en celle for at skrive. Tab går til næste celle.
- **Stil** i menuen ændrer farver og skrifttyper i hele præsentationen. En stil, du gemmer, ligger på din computer. Farver i en importeret CSS-fil bliver ikke ændret.

## Kommentarer og tidligere udgaver

- **Kommentarer** hører til slidet eller det, du har valgt. De ligger i .deck-filen, så slet dem, før du sender den til nogen, der ikke skal se dem. De kommer ikke med i skabeloner og eksport.
- **Fil → Tidligere udgaver:** Offstage gemmer en udgave cirka hvert 10. minut og alt fra det sidste døgn, derefter én om dagen i en måned. De ligger kun på din computer. Filer over 40 MB, typisk video, bliver ikke gemt igen.

## Eksport til PowerPoint

Hvert slide bliver et billede med rigtige tekstfelter ovenpå, og noterne følger med. Former, billeder og diagrammer kan altså ikke rettes hver for sig. Skrifttyper skal være installeret på den computer, der åbner filen.

## Diagrammer fra spørgeskemaer

Åbn **Indsæt → Data og diagrammer**, og importér en fil fra Excel, CSV eller LibreOffice. Den kan komme fra Forms, Google eller SurveyMonkey, eller være en lille tabel med færdige tal.

- Hvert spørgsmål bliver til et diagram i listen. Klik på et for at sætte det på slidet, eller sæt flueben ved flere og tryk **Lav slides**.
- Offstage kender enkeltvalg, flervalg, skalaer, skemaer med flere udsagn og tal. Svar som "meget enig" til "meget uenig" kommer i den rigtige rækkefølge. Spørgsmål i træk med samme skala bliver samlet i ét skema, som du kan dele op igen.
- Der bliver kun talt, aldrig analyseret. Procenter er af dem, der har svaret på spørgsmålet. Under 20 svar vises antal i stedet, men det kan ændres.
- **Biblioteket** er det samme i alle præsentationer. Er der kommet flere svar, så tryk **Hent nye tal** eller **Opdatér fra ny fil**. Så får alle diagrammer i den åbne præsentation de nye tal og beholder deres udseende. Åbner du en anden præsentation med ældre tal, siger fanen **Data** til, og ét klik opdaterer den.
- **Gem udseende i biblioteket** gør et diagrams type, farve og titel til standard for spørgsmålet.
- Navne, mails, tidspunkter og fritekst bliver ikke vist. Biblioteket og dine slides indeholder kun optællinger. Har kun få svaret, kan en optælling stadig pege på en person.

## Prototyper

Vælg **Indsæt → Prototype eller hjemmeside**, indsæt et link, og vælg den skærm, siden er lavet til. Det kan være Figma, en hjemmeside eller `localhost`.

- Under præsentationen åbner et klik eller P prototypen i fuld størrelse. Esc lukker den, og clickeren skifter slide som ellers.
- Siden får altid de mål, du har valgt, og Offstage zoomer kun resultatet. `vh`, `vw` og media queries er derfor de samme på alle skærme (højst en pixel fra på grund af afrunding).
- Der kører kun én kopi, og det er den, publikum ser. På din egen skærm er der et livebillede, hvor du kan klikke, scrolle og skrive. Hold musen over og tegnefilm i høj fart kan se lidt anderledes ud dér. Driller noget, så flyt musen over på den store skærm og brug siden direkte.
- **Åbn og log ind** åbner siden i et almindeligt vindue. Login bliver husket til præsentationen. Nogle, fx Google, kan afvise login i andet end en rigtig browser.
- Slidet viser et gemt billede. Det bruges også, hvis siden ikke svarer, og i PDF'en, hvor linket kan klikkes på.
- I Kollab får de andre linket og billedet, men skal selv logge ind. Et link til `localhost` virker kun på den computer, hvor siden kører.
- En fremmed side kan ikke nå præsentationen eller resten af appen.

## Samarbejde

1. Værten trykker **Kollab**, **Start samarbejde** og sender koden.
2. De andre trykker **Kollab** i deres egen Offstage og indsætter koden.

Forbindelsen går direkte mellem computerne med [iroh](https://docs.iroh.computer) og er krypteret. Der skal ikke åbnes porte i routeren. Kan I ikke nå hinanden direkte, går trafikken krypteret gennem irohs offentlige mellemled. De er beregnet til test og har begrænset hastighed, så brug jeres egne til fast brug (`presets::N0` i `src-tauri/src/collab.rs`).

- Der er to koder. Med den ene kan man se og ændre alt, og med den anden kan man kun se med. Værtens computer afviser ændringer fra dem, der ser med. Koderne virker, til værten stopper.
- Alle skal have samme version af Offstage.
- Værtens computer skal være tændt med Offstage åben. Ryger forbindelsen, kan alle arbejde videre, og ændringerne flettes, når den er tilbage.
- Når samarbejdet stopper, har alle en kopi. Gem den som fil. Har du den åben, næste gang du deltager, bliver dine ændringer flettet ind.
- Fortryd rammer kun dine egne ændringer.
- Retter to personer den samme egenskab på det samme element samtidig, vinder den ene.
- Under **HTML** bliver koden først delt, når du klikker ud af feltet.
- Imens du præsenterer, kan de andre rette, men publikum ser først ændringerne på slides, der ikke er indlæst endnu.

## AI

Åbn **AI** i menuen til venstre, slå adgangen til, og følg vejledningen for Claude Code, Claude på computeren eller Cursor. Derefter kan du skrive fx "lav tre slides om resultaterne i min åbne præsentation".

- AI'en kan læse, tilføje, rette, flytte og slette slides, skrive noter og se et billede af resultatet. Hver handling kan fortrydes med Cmd/Ctrl+Z.
- Adgangen er slået fra, til du selv slår den til. Forbindelsen er lokal og kræver en nøgle, som skiftes, hver gang appen åbner.
- Det, AI'en læser, bliver sendt til udbyderen af den.
- Flytter du Offstage til en ny mappe, skal du kopiere opsætningen igen, fordi stien er en anden.
- Billeder af slides er afprøvet på Linux. På Mac og Windows bruger de systemets egen browser og er kun tjekket for kodefejl.

## HTML

Offstage undersøger koden, før den bliver til slides.

- **Et færdigt oplæg** går lige ind. Det kan være `<section>`, `.slide` eller ens blokke med et andet navn, fx `.page`. Er slides lavet i en fast størrelse, fx 1280 × 720, passer lærredet sig til.
- **Oplæggets egen kode** kommer med. Offstage bladrer det igennem ved importen og husker, hvordan man når hvert slide, og hvilke klik det selv bruger. Under Afspil og præsentation kører det i sin oprindelige side, så animationer, tegninger og knapper virker. Det gælder oplæg, hvor slides står i HTML-filen. Reagerer oplægget ikke på piletasterne, starter hvert slide for sig selv.
- I **Redigér** står koden stille. Retter du noget, som koden selv skriver, bliver det lavet om igen. Slå så **Filens egen kode** fra på slidet.
- Klik med musen inde i et oplæg sker kun i det vindue, du klikker i. Klik med taster og clicker følges ad på begge skærme.
- **En almindelig side** giver fire valg: del den op i slides, vis det hele på ét slide, behold den som en side, der kan scrolles, eller kopiér et prompt, så en AI laver den om. Menu og footer bliver udeladt på forhånd, men kan tages med.
- **Sider bygget med JavaScript** bliver gemt, som de ser ud, når scripts har kørt. Knapper og menuer på dem virker derfor ikke. Tailwind bliver også gemt, så det virker uden internet.
- **React- og Vue-kildekode** kan ikke vises direkte. Du får et prompt, der laver den om.
- Kode kopieret fra en chat må gerne have ``` og tekst omkring sig.
- `<aside class="notes">` bliver til talenoter.
- Relative billeder, skrifttyper, CSS, JavaScript, lyd og video kopieres med, når du vælger en fil. Andre filtyper springes over, så fremmed HTML ikke kan få fat i private filer.
- Skrifttyper fra Google Fonts og Bunny Fonts hentes automatisk ned i præsentationen, så de virker uden internet. Det kræver internet første gang.
- Slides kører isoleret og kan ikke nå appen eller hinanden.

## Eksport

Vælg **Fil → Eksportér**, og vælg PDF, PowerPoint eller PNG, hele præsentationen eller ét slide.

- I PDF'en er hvert slide et billede med usynlig tekst ovenpå, så man kan søge, kopiere og klikke på links. Tegn uden for vesteuropæiske sprog kan ses, men ikke søges frem.
- Video bliver til et stillbillede. Af sider, der kan scrolles, kommer kun toppen med.

## Begrænsninger

- Klik inde i et slide sker kun i det vindue, du klikker i. Dine klik på noteskærmen vises altså ikke for publikum.
- Det næste slide indlæses på forhånd. CSS-animationer starter forfra, når det vises, men animationer styret af JavaScript kan være begyndt.
- Det, JavaScript selv tegner på et slide, kan ikke rettes med musen.

## Koden

- `src-tauri/src/display/`: skærmskift, én fil pr. system
- `src-tauri/src/present.rs`: præsentationens tilstand, vinduer og kabelovervågning
- `src-tauri/src/edit.js`: redigering på slidet. Kører inde i den isolerede iframe
- `src-tauri/src/html.rs`: HTML til slides
- `src-tauri/src/own.js`: kører et importeret oplægs egen kode og bladrer i det
- `src-tauri/src/motion.js` og `steps.js`: animationer og klik, både i editoren og på skærmen
- `src-tauri/src/deck.rs`: .deck-formatet
- `src-tauri/src/protocol.rs`: serverer slides til de isolerede iframes
- `src-tauri/src/collab.rs`: forbindelsen mellem computere
- `src-tauri/src/mcp.rs`, `ai.rs` og `snapshot.rs`: MCP-server, lokal forbindelse og billeder
- `src-tauri/src/library.rs` og `src-tauri/templates/`: seneste filer og skabeloner
- `src/StartPage.tsx`: startsiden
- `src/Rail.tsx`, `src/SidePanels.tsx` og `src/Panel.tsx`: menuen til venstre, dens paneler og højre side
- `src/ui/`: ikoner, menuer og skrifttypen Albert Sans (SIL Open Font License)
- `src-tauri/src/import.rs`, `inspect.js`, `capture.js` og `src/import/`: undersøger og deler almindelige sider
- `src/export/` og `src/camera.ts`: PDF, PNG og billeder af slides
- `src-tauri/src/prototype.rs`, `remote.js` og `src/Mirror.tsx`: prototyper, fjernstyring og livebillede
- `src-tauri/src/data.rs` og `src/data/`: læser regneark, tæller svar og tegner diagrammer
- `src/ai/`: det, en AI kan gøre
- `src/collab/`: fletning (Yjs), deltagere og dialog
- `src/`: brugerfladen i React
