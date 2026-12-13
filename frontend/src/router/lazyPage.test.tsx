// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { lazyPage } from './lazyPage'

vi.mock('@/layout/AppShell', () => ({ AppShell: ({ children, loading }: { children: React.ReactNode; loading?: boolean }) => <div data-testid="shell" data-loading={loading}>{children}</div> }))

const Hello = ({ name }: { name: string }) => <p>hello {name}</p>

test('shows the shell with Loading… until the code arrives, then the page with its props', async () => {
  const Page = lazyPage(() => Promise.resolve(Hello))
  render(<Page name="ada" />)
  expect(screen.getByTestId('shell')).toHaveTextContent('Loading…')
  expect(screen.getByTestId('shell')).toHaveAttribute('data-loading', 'true') // its toolbar is about to be replaced
  expect(await screen.findByText('hello ada')).toBeInTheDocument()
})

test('a bare page loads without the shell', async () => {
  const Page = lazyPage(() => Promise.resolve(Hello), { bare: true })
  render(<Page name="ada" />)
  expect(screen.queryByTestId('shell')).toBeNull()
  expect(await screen.findByText('hello ada')).toBeInTheDocument()
})

test('a remount of a loaded page renders at once, without Loading…', async () => {
  const Page = lazyPage(() => Promise.resolve(Hello))
  const { unmount } = render(<Page name="ada" />)
  await screen.findByText('hello ada')
  unmount()
  render(<Page name="bo" />)
  expect(screen.getByText('hello bo')).toBeInTheDocument()
})

test('a chunk that fails shows Try again, which loads it afresh', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const load = vi.fn<() => Promise<typeof Hello>>().mockRejectedValueOnce(new Error('chunk failed')).mockResolvedValue(Hello)
  const Page = lazyPage(load)
  render(<Page name="ada" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('hello ada')).toBeInTheDocument()
  expect(load).toHaveBeenCalledTimes(2)
})

test("a preloaded page renders at once on its first mount, so a navigation's fade shows the page, not Loading…", async () => {
  const Page = lazyPage(() => Promise.resolve(Hello))
  await Page.preload()
  render(<Page name="ada" />)
  expect(screen.getByText('hello ada')).toBeInTheDocument()
})

test('Loading… waits 150 ms before it shows, like every loading placeholder', () => {
  const Page = lazyPage(() => new Promise<typeof Hello>(() => {}))
  render(<Page name="ada" />)
  expect(screen.getByRole('status')).toHaveClass('motion-safe:delay-150')
})
