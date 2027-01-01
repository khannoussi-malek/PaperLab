import { readFile } from 'node:fs/promises'
import { expect, test } from './fixtures'

const STYLES = ['Index card', 'Reading pattern', 'First page', 'Blueprint', 'Book cover', 'Citation graph']
const PASSPHRASE = 'correct horse battery staple'

// One test: the profile is the one shared row, so nothing may change it beside this.
test('a profile is kept, its card downloads as a picture, and a backup brings it back', async ({ page }, info) => {
  await page.goto('/#/settings/profile')
  const profile = page.getByRole('region', { name: 'Profile', exact: true })
  const card = profile.getByRole('img', { name: /PaperLab ID card/ }).first()
  await profile.getByLabel('Name', { exact: true }).fill('Ada Lovelace')
  await profile.getByLabel('Research field').fill('Analytical engines')
  await profile.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(card).toContainText('Ada Lovelace')
  await expect(card).toContainText('Analytical engines')

  const drawings = new Set<string>()
  for (const name of STYLES) {
    await profile.getByRole('radio', { name }).click()
    await expect(profile.getByRole('radio', { name })).toBeChecked()
    await expect(profile.getByRole('radio', { name })).toBeEnabled() // the save is done
    drawings.add(await card.innerHTML())

    const downloading = page.waitForEvent('download')
    await profile.getByRole('button', { name: 'Download card' }).click()
    const path = info.outputPath(`${name}.png`)
    await (await downloading).saveAs(path)
    const png = await readFile(path)
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1012, 638])
    expect(png.length, 'a blank card would be much smaller').toBeGreaterThan(15_000)
  }
  expect(drawings.size).toBe(STYLES.length)

  await page.reload()
  await expect(profile.getByRole('radio', { name: 'Citation graph' })).toBeChecked()
  await expect(profile.getByLabel('Name', { exact: true })).toHaveValue('Ada Lovelace')
  const shortId = await profile.locator('p .font-mono').innerText()

  await profile.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE)
  await profile.getByLabel('Passphrase again').fill(PASSPHRASE)
  const backingUp = page.waitForEvent('download')
  await profile.getByRole('button', { name: 'Download backup' }).click()
  const backup = info.outputPath('me.paperlab-id')
  await (await backingUp).saveAs(backup)
  expect(await readFile(backup, 'utf8')).not.toContain('Ada Lovelace') // locked, not readable

  await profile.getByLabel('Name', { exact: true }).fill('Someone else')
  await profile.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(card).toContainText('Someone else')

  await profile.getByRole('button', { name: 'Restore an ID…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Restore an ID' })
  await dialog.getByLabel('ID file').setInputFiles(backup)
  await dialog.getByLabel('Backup passphrase').fill('not the passphrase')
  await dialog.getByRole('button', { name: 'Restore this ID' }).click()
  await expect(dialog.getByText("That passphrase doesn't open this file. Your current ID is unchanged.")).toBeVisible()
  await dialog.getByLabel('Backup passphrase').fill(PASSPHRASE)
  await dialog.getByRole('button', { name: 'Restore this ID' }).click()
  await expect(dialog).toBeHidden()
  await expect(card).toContainText('Ada Lovelace')
  await expect(profile.getByLabel('Name', { exact: true })).toHaveValue('Ada Lovelace')
  await expect(profile.locator('p .font-mono')).toHaveText(shortId)
})
