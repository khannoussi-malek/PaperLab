// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { VenueChip } from '@/features/search/VenueChip'

describe('VenueChip', () => {
  it('names the list behind a ranked venue and explains the tier', () => {
    render(<VenueChip tier={1} rank="CORE A*" queryMatch />)
    const chip = screen.getByText('CORE A*')
    expect(chip).toHaveAttribute('title', expect.stringContaining('Top venue'))
    expect(chip).toHaveAttribute('data-tier', '1')
    expect(screen.queryByText('Partial match')).toBeNull()
  })

  it('marks a partial match and an unranked venue', () => {
    render(<VenueChip tier={5} rank="Unranked venue" queryMatch={false} />)
    expect(screen.getByText('Unranked venue')).toHaveAttribute('title', expect.stringContaining('none of the ranking lists'))
    expect(screen.getByText('Partial match')).toHaveAttribute('title', expect.stringContaining('every part of the search'))
  })

  it('shows nothing before the venue is ranked or the hit is checked', () => {
    const { container } = render(<VenueChip tier={null} rank={null} queryMatch={null} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('says how many of your papers a citation-search hit links to', () => {
    render(<VenueChip tier={null} rank={null} queryMatch={null} graphLinks={3} />)
    expect(screen.getByText('Linked to 3 of your papers')).toHaveAttribute('title', expect.stringContaining('cite'))
  })
})
