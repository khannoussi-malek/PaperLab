const HOSTS = [
  'github.com', 'gitlab.com', 'bitbucket.org', 'huggingface.co', 'anonymous.4open.science',
  'osf.io', 'zenodo.org', 'figshare.com', 'datadryad.org',
]
const LINK = new RegExp(`(?<![\\w.-])(${HOSTS.join('|').replaceAll('.', '\\.')})/(?!preprints/)([\\w./~+-]{1,200})`, 'gi')
const MOST = 3

/** The code and data links an abstract gives. A bare Zenodo DOI is left out: many journals deposit the paper itself
 * there. No links says nothing about the paper, as most abstracts give none even when the code is public. */
export function openLinks(abstract: string | null | undefined): { href: string; label: string }[] {
  const found = new Map<string, string>()
  for (const [, host, path] of (abstract ?? '').replace(/www\./gi, '').matchAll(LINK)) {
    if (path.endsWith('-')) continue // a name broken across lines: the part before it is another repository
    const label = `${host.toLowerCase()}/${path.replace(/[./]+$/, '')}`
    if (!label.endsWith('/') && !found.has(label.toLowerCase())) found.set(label.toLowerCase(), label)
  }
  return [...found.values()].slice(0, MOST).map((label) => ({ href: `https://${label}`, label }))
}
