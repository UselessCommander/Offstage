// Laver en installationsfil, man kan sende til andre: npm run installer
// Mac: en .pkg med guide på dansk. Windows: en setup.exe.
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
process.chdir(root)
const { version } = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
const out = join(root, 'Installation')
const windows = process.platform === 'win32'

const run = (program, ...args) => execFileSync(program, args, { stdio: 'inherit', shell: windows })
const has = (program, ...args) => {
  try { execFileSync(program, args, { stdio: 'ignore', shell: windows }); return true } catch { return false }
}
const stop = (message) => {
  console.error(`\n${message}\n`)
  process.exit(1)
}

if (!has('cargo', '--version')) stop('Rust mangler. Installér det fra https://rustup.rs, åbn et nyt terminalvindue, og prøv igen.')
if (!existsSync('node_modules')) run('npm', 'install')
rmSync(out, { recursive: true, force: true })
mkdirSync(out)

if (process.platform === 'darwin') mac()
else if (windows) win()
else stop('Installationsfiler laves på en Mac eller en Windows-computer.')

function mac() {
  // Én fil til både Apple-chips og Intel, når rustup kan hente det andet system.
  const both = has('rustup', 'target', 'add', 'aarch64-apple-darwin', 'x86_64-apple-darwin')
  console.log(`\nBygger Offstage ${version}${both ? ' til alle Mac-modeller' : ' til denne slags Mac'}. Første gang tager det op til et kvarter.\n`)
  const target = both ? ['--target', 'universal-apple-darwin'] : []
  run('npx', 'tauri', 'build', '--bundles', 'app', ...target)
  const app = join('src-tauri/target', both ? 'universal-apple-darwin' : '', 'release/bundle/macos/Offstage.app')
  if (!existsSync(app)) stop(`Appen blev ikke fundet: ${app}`)

  const work = mkdtempSync(join(tmpdir(), 'offstage-'))
  const content = join(work, 'indhold')
  const resources = join(work, 'guide')
  mkdirSync(content)
  // ditto bevarer signaturen og de særlige rettigheder i en Mac-app.
  run('ditto', app, join(content, 'Offstage.app'))
  cpSync('src-tauri/installer/mac', resources, { recursive: true })

  const scripts = join(work, 'scripts')
  cpSync('src-tauri/installer/scripts', scripts, { recursive: true })
  chmodSync(join(scripts, 'postinstall'), 0o755)

  const parts = join(work, 'dele.plist')
  run('pkgbuild', '--analyze', '--root', content, parts)
  // Ellers kan guiden opdatere en kopi i projektmappen i stedet for den i Programmer.
  run('/usr/libexec/PlistBuddy', '-c', 'Set :0:BundleIsRelocatable false', parts)
  run('pkgbuild', '--root', content, '--component-plist', parts, '--scripts', scripts, '--identifier', 'dk.floweffekt.offstage.pkg', '--version', version, '--install-location', '/Applications', join(work, 'offstage.pkg'))

  const plan = join(work, 'plan.xml')
  const chips = both ? 'arm64,x86_64' : process.arch === 'arm64' ? 'arm64' : 'x86_64'
  writeFileSync(plan, readFileSync('src-tauri/installer/plan.xml', 'utf8').replaceAll('{version}', version).replaceAll('{chips}', chips))
  const file = join(out, `Offstage ${version}.pkg`)
  // Med et betalt Apple Developer-medlemskab kan pakken signeres, så modtagerne slipper for advarslen.
  const sign = process.env.OFFSTAGE_INSTALLER_IDENTITY ? ['--sign', process.env.OFFSTAGE_INSTALLER_IDENTITY] : []
  run('productbuild', '--distribution', plan, '--resources', resources, '--package-path', work, ...sign, file)
  rmSync(work, { recursive: true, force: true })
  copyFileSync('src-tauri/installer/laes-mac.txt', join(out, 'Sådan installerer du.txt'))
  console.log(`\nFærdig: ${file}\n`)
  if (!process.env.CI) {
    run('open', out)
    run('open', file)
  }
}

function win() {
  console.log(`\nBygger Offstage ${version}. Første gang tager det op til et kvarter.\n`)
  run('npx', 'tauri', 'build', '--bundles', 'nsis')
  const folder = 'src-tauri/target/release/bundle/nsis'
  const found = readdirSync(folder).find((f) => f.includes(version) && f.endsWith('.exe'))
  if (!found) stop('Installationsfilen blev ikke fundet.')
  copyFileSync(join(folder, found), join(out, `Offstage ${version} installation.exe`))
  copyFileSync('src-tauri/installer/laes-windows.txt', join(out, 'Sådan installerer du.txt'))
  console.log(`\nFærdig. Filen ligger i ${out}\n`)
  if (!process.env.CI) try { execFileSync('explorer', [out]) } catch { /* explorer melder altid en fejlkode */ }
}
