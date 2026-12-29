import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Enter demo' }).click()
  await expect(page.getByRole('heading', { name: 'Recommended for You' })).toBeVisible()
})

test('a visitor enters the demo and opens an explained TV recommendation', async ({ page }) => {
  const card = page.getByRole('article').filter({ has: page.getByRole('link', { name: 'Harbor Street', exact: true }) })
  await expect(card).toContainText(/Because you rated .+ [1-5]★/)

  await card.getByRole('link').click()

  await expect(page).toHaveURL(/\/details\/9101\?type=tv/)
  await expect(page.getByRole('heading', { level: 1, name: 'Harbor Street' })).toBeVisible()
  await expect(page.getByText('2020 • TV show • 52 min per episode')).toBeVisible()
  await expect(page.getByText('Drama, Crime')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Similar titles' })).toContainText('Harbor Street Stories')

  // Second visit is served from the cache and must not lose the extra details
  await page.reload()
  await expect(page.getByText('52 min per episode')).toBeVisible()
})

test('search puts the exact title first and works from the keyboard', async ({ page }) => {
  await page.getByRole('link', { name: 'Search' }).click()
  await page.getByLabel('Search movies and TV shows').fill('harbor street')

  const results = page.getByRole('article').getByRole('link')
  await expect(results).toHaveText(['Harbor Street', 'Harbor Street Stories'])

  await results.first().focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/details\/9101/)
})

test('an expired access token is renewed without logging the visitor out', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('token', 'expired'))
  await page.goto('/library')

  await expect(page.getByRole('link', { name: 'Breaking Bad' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('token'))).not.toBe('expired')
})
