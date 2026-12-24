// Headless interaction check. Only serves the sheet modules and scoped CSS
// to a disposable page. The integration suite exercises the real host.
import {test} from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import {chromium} from "../node_modules/.pnpm/playwright-core@1.65.0/node_modules/playwright-core/index.mjs"

const editor=new URL("../apps/editor/src/",import.meta.url)
const edge=process.env.EDGE_EXE||"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
test("timesheet window editing, preservation, shortening, table exchange, preview and apply",{skip:!fs.existsSync(edge)},async()=>{
  const browser=await chromium.launch({executablePath:edge,headless:true})
  try {
    const page=await browser.newPage({viewport:{width:1280,height:720}})
    page.setDefaultTimeout(4000)
    const errors=[]
    page.on("pageerror",e=>errors.push(e.message))
    const html=`<!doctype html><meta charset="utf-8"><style>${["harbor.css","sheet.css"].map(f=>fs.readFileSync(new URL(f,editor),"utf8")).join("\n")}</style>
      <dialog><header>Timesheet</header><article></article></dialog>
      <script type="module">
      import {sheet} from "/apps/editor/src/sheet.js"
      import {applyPlan} from "/production/plan.mjs"
      const p={id:"p",shots:[{id:"s",duration:240,actors:[]}],fps:24,audio:[]}
      sheet({p,modal:(_,html)=>{
        const el=document.querySelector("article")
        el.innerHTML=html
        document.querySelector("dialog").showModal()
        return el
      }, close(){document.querySelector("dialog").close()},params:()=>({projectId:p.id,expectedRevision:1}),
      async api(op,{plan}){return {project:applyPlan(p,plan),issues:[]}},
      async command(op,{plan}){window.saved=applyPlan(p,plan);return true},toast(){}})
      </script>`
    await page.route("**/*",r=>{
      const url=new URL(r.request().url()).pathname
      if(url==="/")return r.fulfill({contentType:"text/html",body:html})
      if(url==="/apps/editor/src/sheet.js")return r.fulfill({contentType:"text/javascript",body:fs.readFileSync(new URL("sheet.js",editor),"utf8").replace("import './sheet.css'","")})
      if(url==="/production/plan.mjs")return r.fulfill({contentType:"text/javascript",body:fs.readFileSync(new URL("plan.mjs",import.meta.url),"utf8")})
      return r.abort()
    })
    await page.goto("http://localhost/")
    const click=name=>page.getByRole("button",{name,exact:true}).first().click()
    const change=(label,v)=>page.getByLabel(label,{exact:true}).fill(v)
    const rows=page.locator("[data-index]")
    await change("Episode length","42")
    await change("Interval","10")
    await click("Fill timecodes")
    assert.equal(await rows.count(),5)
    await change("Row 2 direction","Look toward the lighthouse")
    await change("Interval","5")
    await click("Fill timecodes")
    assert.equal(await rows.count(),8)
    assert.equal(await page.getByLabel("Row 3 direction").inputValue(),"Look toward the lighthouse")
    await change("Episode length","12")
    await click("Fill timecodes")
    assert.match(await page.getByRole("status").innerText(),/lighthouse/)
    await change("Episode length","42")
    await click("Split")
    assert.equal(await rows.count(),9)
    await click("Undo")
    assert.equal(await rows.count(),8)
    await click("Redo")
    await click("Merge")
    assert.equal(await rows.count(),8)
    for(const [width,height] of [[1280,720],[1024,768],[1440,900]]) {
      await page.setViewportSize({width,height})
      const box=await page.locator("dialog").boundingBox()
      assert(box.width>=720 && box.width<=width && box.height<=height,JSON.stringify(box))
      if(process.env.SHEET_SCREENSHOT && width===1280)await page.screenshot({path:process.env.SHEET_SCREENSHOT})
    }
    await click("Episode plan & import")
    await click("Sheet TSV")
    await click("Preview import")
    assert.match(await page.locator("[data-preview]").innerText(),/8 sheet rows/)
    await click("Apply import")
    assert.equal(await page.evaluate(()=>window.saved.sheet[2].direction),"Look toward the lighthouse")
    assert.deepEqual(errors,[])
  } finally {await browser.close()}
})
