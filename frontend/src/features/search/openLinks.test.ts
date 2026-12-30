import { expect, test } from 'vitest'
import { openLinks } from '@/features/search/openLinks'

test.each([
  ['Our code is available at https://github.com/evalplus/evalplus to help.', ['github.com/evalplus/evalplus']],
  ['(http://www.github.com/a/b.git), and huggingface.co/datasets/x_y.', ['github.com/a/b.git', 'huggingface.co/datasets/x_y']],
  ['availabilityhttps://github.com/ai4nucleome/ContextTAD\n\nContact me', ['github.com/ai4nucleome/ContextTAD']],
  ['at https://github.com/microsoft/StemGNN/\\n', ['github.com/microsoft/StemGNN']],
  ['https://github.com/a/b and again https://GitHub.com/a/b/', ['github.com/a/b']],
  ['data at https://zenodo.org/records/17966993.', ['zenodo.org/records/17966993']],
])('reads the links in %j', (abstract, labels) => {
  const links = openLinks(abstract)
  expect(links.map((l) => l.label)).toEqual(labels)
  expect(links.map((l) => l.href)).toEqual(labels.map((l) => `https://${l}`))
})

test.each([
  null,
  'We mined GitHub and github.com for projects.',
  'https://doi.org/10.5281/zenodo.13893935 Abstract: Teaching English', // a journal depositing the paper itself
  'Preprint at https://osf.io/preprints/psyarxiv/abc12',
  'https://notgithub.com/a/b and https://github.com.evil.example/a',
  'Code at github.com/org/my-\nrepo', // broken across lines: github.com/org/my is another repository
  'javascript:alert(1)//github.community/x',
])('finds none in %j', (abstract) => {
  expect(openLinks(abstract)).toEqual([])
})
