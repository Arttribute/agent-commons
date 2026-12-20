import { missingComputedArtifacts, preferManagedArtifactTools } from './computed-artifact-completion';
const request =
  'Fit regression using input.csv. Save regression.json and regression.png and return their Library links.';
const python = (artifacts: unknown[]) => ({
  name: 'runPythonAnalysis',
  status: 'success',
  result: { toolData: { exitCode: 0, artifacts } },
});
const files = [
  { name: 'regression.json', fileId: 'new-json' },
  { name: 'regression.png', fileId: 'new-plot' },
];
describe('computed artifact completion', () => {
  it.each([
    'Use the portraits from our Library. Keep the other images in the Library. Save these placeholders privately. Create a booking website draft.',
    'Save my website using the existing photos from the library.',
    'Use my Library photos for the cover, then save the changes.',
    'Read the Library document. Save the contact details to my address book.',
  ])('treats the Library as input when saving in-app changes: %s', (prompt) => {
    expect(preferManagedArtifactTools(prompt)).toBe(false);
    expect(missingComputedArtifacts(prompt, [], [])).toEqual([]);
  });
  it.each([
    'Use Library photos and save the website. Also save a copy to my Library.',
    'Use my Library photos. Save a downloadable version of the site.',
    'Read the Library document, then save a PDF.',
    'Use photos from the Library and export the site.',
    'Fit regression on the data and save the results.',
  ])('still verifies unnamed requested outputs: %s', (prompt) => {
    expect(missingComputedArtifacts(prompt, [], [])).toEqual(['a newly generated Library output']);
  });
  it('requires the separately chosen image tool in mixed work, without accepting image generation as the data plot', () => {
    const mixed = 'Create an illustration using generateImage. Separately fit regression using input.csv. Save regression.json and regression.png and return their Library links.';
    const missingImage = 'a creative image saved by the requested image-generation tool';
    const image = { name: 'generateImage', status: 'success', result: { toolData: [{ name: 'illustration.png', fileId: 'fresh-image' }] } };
    expect(missingComputedArtifacts(mixed, ['input.csv'], [python(files)])).toEqual([missingImage]);
    expect(missingComputedArtifacts(mixed, ['input.csv'], [python(files), image])).toEqual([]);
    expect(missingComputedArtifacts(mixed, ['input.csv'], [image])).toEqual(['regression.json', 'regression.png']);
    expect(missingComputedArtifacts(mixed, ['input.csv'], [python(files), { ...image, status: 'error' }])).toEqual([missingImage]);
    expect(missingComputedArtifacts(mixed, ['input.csv'], [python(files), { ...image, result: { fileId: 'audio', name: 'voice.mp3' } }])).toEqual([missingImage]);
    expect(missingComputedArtifacts(mixed, ['input.csv'], [python(files), { name: 'generateMedia', status: 'success', result: { artifact: { itemId: 'fresh-image', name: 'illustration.png' } } }])).toEqual([]);
    expect(missingComputedArtifacts(mixed, ['input.csv'], [python(files), { ...image, result: { requiresApproval: true } }])).toEqual([]);
    const unnamed = 'Create an illustration using generateImage. Separately calculate the mean of the dataset with Python and report the value in chat.';
    expect(missingComputedArtifacts(unnamed, [], [python([])])).toEqual([missingImage]);
    expect(missingComputedArtifacts(unnamed, [], [python([]), image])).toEqual([]);
  });
  it('routes durable Library requests through publishing tools while preserving explicit terminal and selected-folder tasks', () => {
    expect(preferManagedArtifactTools('Save campaign-tracker.html and campaign-data.js in the Library.')).toBe(true);
    expect(preferManagedArtifactTools(request)).toBe(true);
    for (const prompt of ['Explain regression.', 'Inspect the Library CSV with Python; do not export files yet.', 'Save report.md in the selected folder.', 'Build a Next.js app and save report.md in the Library.', 'Use runComputerCommand to save report.md in the Library.', 'Use the terminal to generate regression.png and return Library links.']) expect(preferManagedArtifactTools(prompt)).toBe(false);
    expect(preferManagedArtifactTools('Save report.md in the Library.', true)).toBe(false);
  });
  it('treats reused documents as inputs and accepts only real creative media publication', () => {
    const prompt = 'Save headline.png in the Library. Reload ad-copy.md and preserve brand-sheet.md.';
    const image = { name: 'generateImage', status: 'success', result: { toolData: [{ name: 'headline.png', fileId: 'fresh-image' }] } };
    expect(missingComputedArtifacts(prompt, [], [image])).toEqual([]);
    expect(missingComputedArtifacts(prompt, [], [{ ...image, status: 'error' }])).toEqual(['headline.png']);
    expect(missingComputedArtifacts(prompt, [], [{ name: 'generateMedia', status: 'success', result: { artifact: { itemId: 'fresh-image', name: 'headline.png' } } }])).toEqual([]);
    expect(missingComputedArtifacts(request, ['input.csv'], [{ ...image, result: { toolData: files } }])).toEqual(['regression.json', 'regression.png']);
  });
  it('rejects import-only execution and reading matching files from another chat as output creation', () => {
    expect(
      missingComputedArtifacts(
        request,
        ['input.csv'],
        [
          python([]),
          {
            name: 'readComputerFile',
            status: 'success',
            result: { path: '/old/regression.json', content: '{"slope":2}' },
          },
          {
            name: 'readUploadedFile',
            status: 'success',
            result: { artifacts: files },
          },
        ],
      ),
    ).toEqual(['regression.json', 'regression.png']);
  });
  it('requires every named requested output from verified current creation calls', () => {
    expect(
      missingComputedArtifacts(
        request,
        ['input.csv'],
        [python(files.slice(0, 1))],
      ),
    ).toEqual(['regression.png']);
    expect(
      missingComputedArtifacts(request, ['input.csv'], [python(files)]),
    ).toEqual([]);
  });
  it('does not accept failed calls, missing Library IDs or failed Python output', () => {
    for (const call of [
      { ...python(files), status: 'error' },
      python(files.map(({ name }) => ({ name }))),
      { ...python(files), result: { exitCode: 1, artifacts: files } },
    ])
      expect(missingComputedArtifacts(request, [], [call])).toEqual([
        'regression.json',
        'regression.png',
      ]);
  });
  it('excludes attached source files mentioned after an output verb', () => {
    expect(
      missingComputedArtifacts(
        'Create regression.png from input.csv and return the Library file.',
        ['input.csv'],
        [python([files[1]])],
      ),
    ).toEqual([]);
  });
  it('accepts a generated report following successful data work and unwraps JSON tool results', () => {
    expect(
      missingComputedArtifacts(
        'Analyse the CSV and export report.pdf as a Library artifact.',
        [],
        [
          python([]),
          {
            name: 'createPdfFile',
            status: 'success',
            result: JSON.stringify({
              data: { fileId: 'new-report', name: 'report.pdf' },
            }),
          },
        ],
      ),
    ).toEqual([]);
  });
  it('allows permission requests to wait for owner review', () => {
    expect(
      missingComputedArtifacts(
        request,
        [],
        [
          {
            name: 'requestComputerResources',
            status: 'success',
            result: { requiresConfirmation: true },
          },
        ],
      ),
    ).toEqual([]);
  });
  it('requires every text document explicitly requested in the Library', () => {
    expect(missingComputedArtifacts('Draft brand-sheet.md and ad-copy.md in the Library.', [], [
      { name: 'writeComputerFiles', status: 'success', result: { files: ['brand-sheet.md', 'ad-copy.md'] } },
    ])).toEqual(['brand-sheet.md', 'ad-copy.md']);
    expect(missingComputedArtifacts('Save poem.txt in the Library.', [], [
      { name: 'createTextFile', status: 'success', result: { fileId: 'poem', name: 'poem.txt' } },
    ])).toEqual([]);
  });
  it('requires cloud computation outputs without needing the word Library', () => {
    const prompt = 'Produce headline.png and offer.png with runPythonAnalysis, then save campaign-data.js and landing-page.html.';
    expect(missingComputedArtifacts(prompt, [], [python([])])).toEqual(['headline.png', 'offer.png', 'campaign-data.js', 'landing-page.html']);
    expect(missingComputedArtifacts(prompt, [], [], true)).toEqual([]);
  });
  it.each([
    'Extract the ZIP with Python. Read START HERE.md and report the workflow order. Do not create campaign outputs yet.',
    "Inspect the Library CSV with Python; don't generate charts or export files yet.",
    'Explain regression.',
    'Fit regression and show the slope in chat.',
    'Write a Python code example in chat about Library inputs.',
    'Explain how to save regression.png and use the Library later.',
  ])(
    'does not enforce output creation for informational requests: %s',
    (text) => {
      expect(missingComputedArtifacts(text, [], [])).toEqual([]);
    },
  );
});
