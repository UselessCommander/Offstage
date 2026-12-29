/** Prompt, så en AI kan bygge rigtige slides ud fra indholdet. */
export const slidePrompt = (code: string) => `Lav koden nedenfor om til et oplæg med rigtige slides, som jeg kan importere i Offstage.

Krav:
- Svar kun med ét færdigt HTML-dokument. Al CSS skal ligge i <style> i <head>. Brug ikke React, Tailwind eller andre biblioteker.
- Hvert slide er en <section class="slide"> på præcis 1920 × 1080 px. Intet må gå uden for.
- Ét budskab pr. slide. Del lange afsnit op, og skær menu, footer, knapper og links fra.
- Brødtekst er mindst 32 px og overskrifter mindst 72 px. Ingen tekst under 24 px.
- Behold farver, skrifttyper, billeder og tone fra originalen. Find ikke på nyt indhold.
- Læg det, jeg skal sige, i <aside class="notes"> inde i hver section, og hold teksten på selve slidet kort.

Koden:

\`\`\`
${code}
\`\`\`
`
