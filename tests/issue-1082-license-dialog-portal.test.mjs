// Окно «Что значит одна установка» (ideav/backlogram#1082): у карточек тарифов
// есть hover-сдвиг (transform), а transform делает предка точкой отсчёта для
// position: fixed — окно, отрисованное внутри карточки, сжималось до её размеров,
// пока курсор над карточкой. Окно должно уходить порталом в document.body.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

for (const p of ['site-excel/src/LicenseScopeDialog.tsx', 'src/components/ServiceFeatureText.tsx']) {
  test(`${p}: окно лицензии рендерится порталом в body`, () => {
    const src = readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
    assert.match(src, /import \{ createPortal \} from 'react-dom'/)
    assert.match(src, /createPortal\(<LicenseScopeDialog onClose=\{\(\) => setOpen\(false\)\} \/>, document\.body\)/)
    assert.doesNotMatch(src, /\{open && <LicenseScopeDialog/, 'окно снова рендерится внутри карточки')
  })
}
