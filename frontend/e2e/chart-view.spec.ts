import { addChart, addTable, barSpec, clickBar, expect, test } from './fixtures'

test("a saved chart draws its series and lists its numbers, and a bar opens that cell's spot in the paper", async ({
  page,
  request,
  paperId,
  dataName,
}) => {
  // Cells on page 1, row by row: BERT-L's F1 cell is at [222, 138, 300, 148].
  const table = await addTable(request, paperId, 1, `${dataName} table`, [
    ['System', 'F1'],
    ['BERT-B', '88.5'],
    ['BERT-L', '90.9'],
  ])
  const chart = await addChart(request, `${dataName} chart`, barSpec(table, 'System', ['F1']))

  await page.goto(`/#/charts/${chart.id}`)
  await expect(page.getByRole('heading', { name: `${dataName} chart` })).toBeVisible()
  const view = page.locator('.chart-view')
  await expect(view).toHaveAttribute('data-chart-type', 'bar')
  await expect(view).toHaveAttribute('data-series-count', '1')
  await expect(view.locator('.barlayer .point path')).toHaveCount(2)

  // Toggling the table re-renders the view with a fresh click handler; the plot must redraw in place (Plotly.react),
  // never purge and rebuild for a state change unrelated to the chart's data, or it would lose zoom/pan.
  const plotSvg = await view.locator('.js-plotly-plot .main-svg').first().elementHandle()

  await page.getByRole('button', { name: 'View data table' }).click()
  const numbers = page.getByRole('table', { name: 'Chart data' })
  await expect(numbers.getByRole('row')).toHaveCount(3)
  await expect(numbers.getByRole('row').nth(2)).toContainText('BERT-L90.9')

  expect(await plotSvg?.evaluate((el) => document.body.contains(el))).toBe(true)

  await clickBar(page, 1)
  await expect(page).toHaveURL(new RegExp(`#/papers/${paperId}\\?tab=data$`))
  await expect(page.locator('#reader-panel-tabs').getByRole('button', { name: 'Data' })).toHaveAttribute('data-active', 'true')
  await expect(page.locator('.pdf-page[data-page="1"] .chunk-flash')).toHaveCount(1)
})

test('a chart whose data was deleted says so, and the chart redraws in the dark palette', async ({ page, request, paperId, dataName }) => {
  const table = await addTable(request, paperId, 1, `${dataName} table`, [
    ['System', 'F1', 'EM'],
    ['BERT-B', '88.5', '80.8'],
  ])
  const chart = await addChart(request, `${dataName} chart`, barSpec(table, 'System', ['F1', 'EM']))
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(`/#/charts/${chart.id}`)
  const firstBar = page.locator('.chart-view .barlayer .point path').first()
  await expect(firstBar).toHaveCSS('fill', 'rgb(42, 120, 214)')

  await page.getByRole('button', { name: 'Toggle theme' }).click()
  await page.getByRole('menuitem', { name: 'Dark' }).click()
  await expect(firstBar).toHaveCSS('fill', 'rgb(57, 135, 229)')

  // Remove the EM column with the owner's go-ahead: the chart keeps F1 and warns about the lost series.
  const dataset = await (await request.get(`/api/datasets/${table.id}`)).json()
  const grid = {
    columns: dataset.columns.filter((c: { name: string }) => c.name !== 'EM').map((c: { id: string; name: string }) => ({ id: c.id, name: c.name })),
    rows: dataset.rows.map((row: { id: string; cells: { column_id: string; raw: string }[] }) => ({
      id: row.id,
      cells: row.cells.filter((cell) => cell.column_id !== table.columns[2].id).map((cell) => ({ raw: cell.raw, extracted: cell.raw })),
    })),
  }
  expect((await request.put(`/api/datasets/${table.id}/grid?force=true`, { data: grid })).status()).toBe(200)
  await page.reload()
  await expect(page.locator('.chart-warning')).toHaveText('1 series lost its data')
  await expect(page.locator('.chart-view')).toHaveAttribute('data-series-count', '1')
})

test('a blocked chart library shows an error with its own Retry, which redraws once unblocked', async ({
  page,
  request,
  paperId,
  dataName,
}) => {
  const table = await addTable(request, paperId, 1, `${dataName} table`, [
    ['System', 'F1'],
    ['BERT-B', '88.5'],
  ])
  const chart = await addChart(request, `${dataName} chart`, barSpec(table, 'System', ['F1']))

  // Simulate a flaky network or a stale-deploy 404 on the chart engine's own chunk.
  let blocked = true
  await page.route('**/*plotly*', (route) => (blocked ? route.abort() : route.continue()))

  await page.goto(`/#/charts/${chart.id}`)
  await expect(page.getByText("The chart library didn't load.")).toBeVisible()

  blocked = false
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.locator('.chart-view .barlayer .point path')).toHaveCount(1)
})

test('navigating from one chart to another purges the old plot instead of leaking it', async ({
  page,
  request,
  paperId,
  dataName,
}) => {
  const tableA = await addTable(request, paperId, 1, `${dataName} tableA`, [
    ['System', 'F1'],
    ['BERT-B', '88.5'],
  ])
  const chartA = await addChart(request, `${dataName} chartA`, barSpec(tableA, 'System', ['F1']))
  const tableB = await addTable(request, paperId, 1, `${dataName} tableB`, [
    ['System', 'F1'],
    ['XLNet', '90.0'],
  ])
  const chartB = await addChart(request, `${dataName} chartB`, barSpec(tableB, 'System', ['F1']))

  await page.goto(`/#/charts/${chartA.id}`)
  await expect(page.locator('.chart-view .barlayer .point path')).toHaveCount(1)
  const plotA = await page.locator('.js-plotly-plot').first().elementHandle()

  // `ChartPage` is keyed by chart id, so this unmounts chart A's `PlotlyChart` entirely and mounts a fresh one for B
  // — the same navigation `window.location.hash = sourceHref(...)` in `ChartView` performs.
  await page.evaluate((id) => {
    window.location.hash = `#/charts/${id}`
  }, chartB.id)
  await expect(page.getByRole('heading', { name: `${dataName} chartB` })).toBeVisible()
  await expect(page.locator('.chart-view .barlayer .point path')).toHaveCount(1)

  // `Plotly.purge` deletes its internal state (`_fullLayout` among it) from the graph div; still having it on A's
  // now-detached node means A's plot and its listeners were never torn down — a leak on every chart-to-chart visit.
  expect(await plotA?.evaluate((el) => (el as unknown as { _fullLayout?: unknown })._fullLayout)).toBeUndefined()
})
