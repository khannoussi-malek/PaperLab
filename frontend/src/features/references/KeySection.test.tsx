// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { KeySection } from './KeySection'

const radford = { id: '1', name: 'Alec Radford', papers: 3, works: 4 }
const neurips = { name: 'NeurIPS', papers: 2, works: 5 }

test('a key author links to their Semantic Scholar page and each row gives its counts', () => {
  render(<KeySection authors={[radford]} venues={[neurips]} />)
  const section = screen.getByRole('region', { name: 'Key authors and venues' })
  const author = within(section).getByRole('link', { name: 'Alec Radford' })
  expect(author).toHaveAttribute('href', 'https://www.semanticscholar.org/author/1')
  expect(author).toHaveAttribute('target', '_blank')
  expect(within(section).getByText("in 3 of your papers' references · 4 works")).toBeInTheDocument()
  expect(within(section).getByText('NeurIPS')).toBeInTheDocument()
  expect(within(section).getByText("in 2 of your papers' references · 5 works")).toBeInTheDocument()
})

test('venues with no authors yet say how to fill the authors in', () => {
  render(<KeySection authors={[]} venues={[neurips]} />)
  expect(
    screen.getByText(
      "No author is in the references of two of your papers yet. References fetched before authors were counted need fetching again.",
    ),
  ).toBeInTheDocument()
})

test('the section is hidden when there is nothing to show', () => {
  const { container } = render(<KeySection authors={[]} venues={[]} />)
  expect(container).toBeEmptyDOMElement()
})
