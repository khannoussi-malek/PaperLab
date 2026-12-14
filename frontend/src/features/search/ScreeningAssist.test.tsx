// @vitest-environment jsdom
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { ScreeningCriteria } from '@/features/search/ScreeningAssist'
import { SuggestButton, SuggestStatus } from '@/features/search/Suggest'
import { useSuggestions } from '@/features/search/useSuggestions'

/** The parts as the Search tab places them: criteria in a fold, the button in the toolbar, its status under that. */
function ScreeningAssist({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState(false)
  const suggest = useSuggestions(workspaceId)
  return (
    <>
      <ScreeningCriteria workspaceId={workspaceId} open={open} onOpenChange={setOpen} />
      <SuggestButton suggest={suggest} onAddCriteria={() => setOpen(true)} />
      <SuggestStatus suggest={suggest} />
    </>
  )
}

// No shared renderWithClient helper exists yet — copied from SearchTab.test.tsx's own wrapper.
function renderWithClient(ui: React.ReactElement, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return { client, ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>) }
}

const state = (over = {}) => ({
  criteria: 'RCTs on sleep', research_question: null, inclusion_criteria: 'RCTs on sleep', exclusion_criteria: null,
  prescreen_after_scheduled_runs: true, auto_import_min_relevance: null, ranked_used: false, suggest_status: 'idle', suggest_done: 0, suggest_total: 0,
  suggest_error: null, model_label: 'Ollama · qwen3:8b', model_is_local: true, model_host: 'localhost', ...over,
})

function stubFetch(routes: Record<string, (init?: RequestInit) => unknown>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${new URL(url, 'http://x').pathname}`
    const body = routes[key]?.(init)
    return new Response(JSON.stringify(body ?? {}), { status: body === undefined ? 404 : 200 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())
const base = '/api/workspaces/w1/search'

describe('ScreeningAssist', () => {
  it('says how many hits the auto pre-screen left for a manual Suggest', async () => {
    stubFetch({ [`GET ${base}/screening`]: () => state({ capped: '200 of 8226', capped_left: 8026 }) })
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    expect(await screen.findByText(/Auto pre-screen scored 200 of 8226 new results/)).toBeInTheDocument()
    expect(screen.getByText(/8026 wait for Suggest/)).toBeInTheDocument()
  })

  it('saves the research question and both criteria with one PUT', async () => {
    const fetchMock = stubFetch({ [`GET ${base}/screening`]: () => state({ criteria: null }), [`PUT ${base}/screening`]: () => state() })
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    fireEvent.change(await screen.findByLabelText('Research question'), { target: { value: 'Does sleep help memory?' } })
    fireEvent.change(screen.getByLabelText('Include when…'), { target: { value: 'RCTs' } })
    fireEvent.change(screen.getByLabelText('Exclude when…'), { target: { value: 'animal studies' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save criteria' }))
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `${base}/screening`,
        expect.objectContaining({
          method: 'PUT',
          body: JSON.stringify({
            research_question: 'Does sleep help memory?', inclusion_criteria: 'RCTs', exclusion_criteria: 'animal studies',
          }),
        }),
      ),
    )
  })

  it('holds the fields while a save is on its way, so nothing typed after it is lost', async () => {
    stubFetch({ [`GET ${base}/screening`]: () => state() })
    const { client } = renderWithClient(<ScreeningAssist workspaceId="w1" />)
    const question = await screen.findByLabelText('Research question')
    fireEvent.change(question, { target: { value: 'Does sleep help?' } })
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {}))) // the save never answers
    fireEvent.click(screen.getByRole('button', { name: 'Save criteria' }))
    await waitFor(() => expect(question).toBeDisabled())
    client.clear()
  })

  it('explains pre-screening in a term beside the switch label', async () => {
    stubFetch({ [`GET ${base}/screening`]: () => state() })
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    await screen.findByRole('switch', { name: /Pre-screen new results/ })
    expect(screen.getByRole('button', { name: 'What is pre-screening?' })).toBeInTheDocument()
  })

  it('saves the pre-screen switch and the auto-import choice on their own', async () => {
    const fetchMock = stubFetch({ [`GET ${base}/screening`]: () => state(), [`PUT ${base}/screening`]: () => state() })
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    fireEvent.click(await screen.findByRole('switch', { name: 'Pre-screen new results after a scheduled search (local model only)' }))
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(`${base}/screening`, expect.objectContaining({ body: '{"prescreen_after_scheduled_runs":false}' })),
    )
    fireEvent.change(screen.getByLabelText('Import free PDFs automatically for results rated'), { target: { value: '4' } })
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(`${base}/screening`, expect.objectContaining({ body: '{"auto_import_min_relevance":4}' })),
    )
    expect(screen.getByText('Off by default. Only free PDFs are imported; your decisions stay yours.')).toBeInTheDocument()
  })

  it('shows the server message when criteria cannot change while suggestions run', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'PUT'
        ? new Response(JSON.stringify({ detail: 'Stop the suggestions before changing the criteria' }), { status: 409 })
        : new Response(JSON.stringify(state({ criteria: null })), { status: 200 })))
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    fireEvent.change(await screen.findByLabelText('Research question'), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save criteria' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Stop the suggestions before changing the criteria')
  })

  it('starts suggestions without asking for a local model', async () => {
    const confirm = vi.spyOn(window, 'confirm')
    const fetchMock = stubFetch({ [`GET ${base}/screening`]: () => state(), [`POST ${base}/suggestions`]: () => state({ suggest_status: 'running' }) })
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Suggest with AI' }))
    expect(confirm).not.toHaveBeenCalled()
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(`${base}/suggestions`, expect.objectContaining({ body: '{"confirm_remote":false}' })),
    )
  })

  it('asks before sending abstracts to a cloud model', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const fetchMock = stubFetch({ [`GET ${base}/screening`]: () => state({ model_is_local: false, model_host: 'api.openai.com' }) })
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Suggest with AI' }))
    expect(confirm).toHaveBeenCalledWith('Abstracts will be sent to api.openai.com and may cost money. Continue?')
    expect(fetchMock).not.toHaveBeenCalledWith(`${base}/suggestions`, expect.anything())
  })

  it('shows progress and a Stop button while running', async () => {
    stubFetch({ [`GET ${base}/screening`]: () => state({ suggest_status: 'running', suggest_done: 140, suggest_total: 2710 }) })
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    expect(await screen.findByText('Suggesting… 140 / 2710')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
  })

  it('without a chat model the button goes to where you set one up', async () => {
    stubFetch({ [`GET ${base}/screening`]: () => state({ model_label: null, model_is_local: null, model_host: null }) })
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    expect(await screen.findByRole('link', { name: 'Set up AI suggestions' })).toHaveAttribute('href', '#/settings/models')
    expect(screen.queryByRole('button', { name: 'Suggest with AI' })).toBeNull()
  })

  it.each([
    ["Can't reach localhost:11434"],
    ["Model auto/chat isn't available on omnirout"],
    ['Key rejected by OpenAI'],
    ['Set up a chat model in Settings first'],
  ])('a model problem is one line with the button that fixes it: %s', async (message) => {
    stubFetch({ [`GET ${base}/screening`]: () => state({ suggest_error: message, judged: 7896, not_judged: 12741 }) })
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(message)
    expect(alert).toHaveTextContent('12,741 results have no AI rating.')
    expect(within(alert).getByRole('link', { name: 'Choose a model' })).toHaveAttribute('href', '#/settings/models')
  })

  it('any other problem is shown whole, with no button that would not help', async () => {
    const message = 'Stopped at the 6-hour limit after 10 of 20; press Suggest to continue with the rest.'
    stubFetch({ [`GET ${base}/screening`]: () => state({ suggest_error: message }) })
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.queryByRole('link', { name: 'Choose a model' })).toBeNull()
  })

  it('the criteria fold says what the AI rated and what it could not', async () => {
    stubFetch({ [`GET ${base}/screening`]: () => state({ judged: 7896, not_judged: 12741 }) })
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    const text = await screen.findByText(/The model judged 7,896; 12,741 got no rating/)
    expect(text.closest('details')).not.toBeNull()
  })

  it('starts folded even with nothing saved, so the results stay in view; the hint opens it', async () => {
    stubFetch({ [`GET ${base}/screening`]: () => state({ inclusion_criteria: null, criteria: null }) })
    const first = renderWithClient(<ScreeningAssist workspaceId="w1" />)
    await screen.findByText('Screening criteria')
    expect(document.querySelector('details')).toHaveProperty('open', false)
    fireEvent.click(screen.getByRole('button', { name: 'Set up AI suggestions' }))
    expect(document.querySelector('details')).toHaveProperty('open', true)
    first.unmount()
    stubFetch({ [`GET ${base}/screening`]: () => state({ research_question: 'Does sleep help memory?' }) })
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    await screen.findByText('Screening criteria')
    expect(document.querySelector('summary')).toHaveTextContent('Does sleep help memory?')
    expect(document.querySelector('details')).toHaveProperty('open', false)
    expect(screen.getByRole('button', { name: 'Suggest with AI' })).toBeEnabled()
  })

  it('does not fold the panel after the first criteria are saved', async () => {
    let saved = false
    stubFetch({
      [`GET ${base}/screening`]: () => state({ inclusion_criteria: saved ? 'RCTs' : null, criteria: null }),
      [`PUT ${base}/screening`]: () => { saved = true; return state({ inclusion_criteria: 'RCTs' }) },
    })
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    fireEvent.click(await screen.findByText('Screening criteria'))
    fireEvent.change(await screen.findByLabelText('Include when…'), { target: { value: 'RCTs' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save criteria' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Suggest with AI' })).toBeEnabled())
    expect(document.querySelector('details')).toHaveProperty('open', true)
  })

  it('needs a research question or inclusion criteria: exclusion alone is not enough', async () => {
    stubFetch({ [`GET ${base}/screening`]: () => state({ inclusion_criteria: null, exclusion_criteria: 'animal studies', criteria: null }) })
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    expect(await screen.findByRole('button', { name: 'Set up AI suggestions' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Suggest with AI' })).toBeNull()
  })

  it('the collapsed criteria say what is set', async () => {
    stubFetch({ [`GET ${base}/screening`]: () => state({ research_question: 'Does sleep help memory?' }) })
    const first = renderWithClient(<ScreeningAssist workspaceId="w1" />)
    await screen.findByText('Screening criteria')
    expect(document.querySelector('summary')).toHaveTextContent('Does sleep help memory?')
    first.unmount()
    stubFetch({ [`GET ${base}/screening`]: () => state({ research_question: null }) }) // inclusion criteria alone are enough
    const second = renderWithClient(<ScreeningAssist workspaceId="w1" />)
    await screen.findByText('Screening criteria')
    expect(document.querySelector('summary')).toHaveTextContent('Screening criteria · Set')
    second.unmount()
    stubFetch({ [`GET ${base}/screening`]: () => state({ research_question: null, inclusion_criteria: null }) })
    renderWithClient(<ScreeningAssist workspaceId="w1" />)
    await screen.findByText('Screening criteria')
    expect(document.querySelector('summary')).toHaveTextContent('Not set: AI suggestions need it')
  })
})
