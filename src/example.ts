export const example = `<!doctype html>
<html lang="da">
<head>
<title>Eksempel</title>
<style>
  body { font-family: Georgia, serif; background: #1d2a26; color: #f4f1ea; }
  section { padding: 130px 150px; display: flex; flex-direction: column; justify-content: center; }
  h1 { font-size: 150px; line-height: 1; margin: 0 0 50px; max-width: 1400px; font-weight: 400; }
  p, li { font: 46px/1.45 system-ui, sans-serif; max-width: 1250px; margin: 0; }
  li { margin-bottom: 26px; }
  .light { background: #f4f1ea; color: #1d2a26; }
  button { font: 600 46px system-ui; padding: 28px 52px; border: 0; background: #e8a33d; color: #1d2a26; align-self: flex-start; margin-top: 60px; }
</style>
</head>
<body>
<section>
  <h1>Dine noter bliver hos dig</h1>
  <p>Publikum ser kun det her.</p>
  <aside class="notes"><p>Velkommen!</p><p>Det her kan kun du se, også selvom skærmene var dubleret, da du startede.</p></aside>
</section>
<section class="light">
  <h1>Almindelig HTML</h1>
  <ul>
    <li>Hver section er et slide</li>
    <li>Noter ligger i aside class="notes"</li>
    <li>CSS og JavaScript virker som på en hjemmeside</li>
  </ul>
  <aside class="notes">Tryk B, hvis du vil have folk til at kigge på dig i stedet for skærmen.</aside>
</section>
<section>
  <h1>Og det kan være interaktivt</h1>
  <button onclick="this.textContent = 'Klikket ' + (this.n = (this.n || 0) + 1) + ' gange'">Klik på mig</button>
  <aside class="notes">Piletasterne virker stadig, efter du har klikket på knappen.</aside>
</section>
</body>
</html>`
