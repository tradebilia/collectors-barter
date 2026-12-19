import { describe, expect, it } from 'vitest';
import { createSportsCardComparisonResolver } from './testAiSportsCardResolvedMetadata';

const TITLE = '1980 Topps Baseball Rickey Henderson #482 RC PSA 7 AUTO 10';
function resolve(field: string, patch: Record<string,unknown> = {}) {
  const candidate = {title:TITLE,...patch};
  const before = structuredClone(candidate);
  const result = createSportsCardComparisonResolver(candidate,String(candidate.title))(field);
  expect(candidate).toEqual(before);
  return result;
}

describe('bounded Sports Card comparison evidence', () => {
  it.each([
    ['grade', {grade:{value:'7'}}],
    ['cardNumber', {cardNumber:{value:'482'}}],
    ['year', {year:{value:'1980'}}],
    ['rookieCard', {rookieCard:{value:true}}],
    ['manufacturer', {manufacturer:{value:'Topps'}}],
    ['grade', {details:'{malformed'}],
    ['grade', {details:'not JSON metadata'}],
    ['grade', {itemDetails:{grade:'x'.repeat(5000)}}],
    ['grade', {itemDetails:{grade:Array.from({length:257},()=> '7')}}],
    ['grade', {title:TITLE+'x'.repeat(20001)}],
    ['grade', {description:'x'.repeat(20001)}],
  ] as const)('does not fill %s over an unsupported or bounded original', (field,patch) => {
    const result = resolve(field,patch);
    expect(result.state).toBe('ambiguous');
    expect(result.source).toBeNull();
  });

  it.each([
    ['manufacturer','1980 not Topps Rickey Henderson #482'],
    ['manufacturer','1980 maybe Topps Rickey Henderson #482'],
    ['manufacturer','1980 Topps? Rickey Henderson #482'],
    ['grade','1980 Topps Rickey Henderson #482 PSA 7 (f5)'],
    ['grade','1980 Topps Rickey Henderson #482 PSA/DNA GEM MT 10'],
    ['gradingCompany','1980 Topps Rickey Henderson #482 PSA certification number 12345'],
    ['player',TITLE],
    ['setName',TITLE],
    ['productName',TITLE],
  ])('does not infer unsupported %s from title %s', (field,title) => {
    const result = resolve(field,{title});
    expect(result.state).not.toBe('resolved');
    expect(result.value).toBe('Unknown');
  });

  it('retains every opposing description occurrence instead of choosing the first', () => {
    const result = resolve('manufacturer',{title:'Rickey Henderson card',description:'Manufacturer: Topps. Manufacturer: Fleer.'});
    expect(result.state).toBe('conflicted');
    expect(result.value).toBe('Unknown');
    expect(result.observations.filter(o=>o.source==='description').map(o=>o.value)).toEqual(['Topps','Fleer']);
  });
  it('retains disagreement between top-level and normalized raw description channels', () => {
    const result = resolve('manufacturer',{title:'Rickey Henderson card',description:'Manufacturer: Topps.',rawMetadata:{description:'Manufacturer: Fleer.'}});
    expect(result.state).toBe('conflicted');
    expect(result.observations.some(o=>o.source==='description'&&o.path.startsWith('rawMetadata.description')&&o.value==='Fleer')).toBe(true);
  });
  it.each([false,'No',0])('does not mistake meaningful rookie %s for missing evidence', rookieCard => {
    const result = resolve('rookieCard',{title:'Rickey Henderson card',rookieCard});
    expect(result).toMatchObject({state:'resolved',source:'metadata',originalValue:String(rookieCard),value:String(rookieCard)});
  });
  it('does not allow an array/custom alias conflict to be hidden by a primary value', () => {
    const result = resolve('manufacturer',{manufacturer:'Topps',itemDetails:{brand:['Topps','Fleer']}});
    expect(result).toMatchObject({state:'conflicted',value:'Topps',source:null});
    expect(result.observations.some(o=>o.path.includes('brand[1]')&&o.value==='Fleer')).toBe(true);
  });
  it('does not infer a whole-set physical grade from its graded member', () => {
    const result = resolve('grade',{title:'1980 Topps Complete Set including Rickey Henderson #482 PSA 7'});
    expect(result.state).not.toBe('resolved');
    expect(result.value).toBe('Unknown');
  });
  it('keeps a full candidate-owned Hockey season distinct from a serial number', () => {
    const candidate = {title:'1986-87 OPC Hockey Wax Box'};
    const reader = createSportsCardComparisonResolver(candidate,candidate.title);
    expect(reader('year')).toMatchObject({state:'resolved',source:'title',value:'1986-87'});
    expect(reader('serialNumbered')).toMatchObject({state:'missing',source:null,value:'Unknown'});
  });
  it('does not assume a qualifying sport from a target that is not an input', () => {
    expect(resolve('year',{title:'1986-87 Topps Wax Box'})).toMatchObject({state:'ambiguous',value:'Unknown'});
  });
  it('keeps an outside-season original independently restrictive', () => {
    const result = resolve('year',{title:'1986-87 OPC Hockey Wax Box',year:['1986','1988']});
    expect(result).toMatchObject({state:'conflicted',source:null,value:'1986'});
  });
  it('reports malformed original serial status rather than filling a readable neighboring title print-run', () => {
    expect(resolve('serialNumbered',{title:'1980 Topps Rickey Henderson #482 12/50',serialNumbered:'maybe'})).toMatchObject({state:'ambiguous',source:null,value:'maybe'});
  });
});

const BOX = '1987 Topps Baseball Wax Box';
describe('Sports Card resolved company compatibility', () => {
  it.each(['authenticationCompany', 'gradingCompany', 'certificationCompany', 'grader', 'authenticator'])('uses the candidate-owned %s alias on an actual unopened product', alias => {
    const result = resolve('authenticationCompany', { title: BOX, itemDetails: { [alias]: 'BBCE' } });
    expect(result).toMatchObject({ state: 'resolved', source: 'metadata', value: 'BBCE', originalValue: 'BBCE' });
    expect(result.observations.some(o => o.path === `itemDetails.${alias}` && o.raw === 'BBCE')).toBe(true);
  });
  it('rejects a manufacturer authenticator but keeps its original beside independently resolved title BBCE', () => {
    const result = resolve('authenticationCompany', { title: `${BOX} BBCE`, itemDetails: { gradingCompany: 'Topps' } });
    expect(result).toMatchObject({ state: 'resolved', source: 'title', originalValue: 'Topps', value: 'BBCE' });
    expect(result.reason).toMatch(/manufacturer.*reject|reject.*manufacturer/i);
    expect(result.observations.some(o => o.raw === 'Topps' && o.path === 'itemDetails.gradingCompany')).toBe(true);
  });
  it('does not treat a rejected manufacturer with no authenticator as a resolved company', () => {
    const result = resolve('authenticationCompany', { title: BOX, authenticationCompany: 'Topps' });
    expect(result).toMatchObject({ state: 'ambiguous', source: null, originalValue: 'Topps' });
    expect(result.reason).toMatch(/manufacturer.*reject|reject.*manufacturer/i);
  });
  it('preserves a valid opposing alias rather than selecting title BBCE', () => {
    const result = resolve('authenticationCompany', { title: `${BOX} BBCE`, itemDetails: { gradingCompany: 'PSA', certificationCompany: 'BBCE' } });
    expect(result).toMatchObject({ state: 'conflicted', source: null, originalValue: 'PSA', value: 'PSA' });
    expect(result.observations.some(o => o.raw === 'PSA')).toBe(true);
    expect(result.observations.some(o => o.raw === 'BBCE')).toBe(true);
  });
  it('normalizes established equivalent company spellings without erasing the supplied display', () => {
    expect(resolve('authenticationCompany', { title: `${BOX} BBCE`, authenticationCompany: 'Baseball Card Exchange' }))
      .toMatchObject({ state: 'resolved', source: 'metadata', value: 'Baseball Card Exchange' });
  });
  it.each(['Authentication Company', 'Certification Company', 'Grading Company'])('reads explicit description %s facts with description provenance', label => {
    const result = resolve('authenticationCompany', { title: BOX, description: `${label}: BBCE.` });
    expect(result).toMatchObject({ state: 'resolved', source: 'description', originalValue: 'Unknown', value: 'BBCE' });
    expect(result.observations.some(o => o.source === 'description' && o.path.startsWith('description['))).toBe(true);
  });
  it('keeps every explicit opposing description company fact', () => {
    expect(resolve('authenticationCompany', { title: BOX, description: 'Authentication Company: BBCE. Certification Company: PSA.' }))
      .toMatchObject({ state: 'conflicted', source: null, value: 'Unknown' });
  });
  it.each(['single_card', 'card_set'])('does not borrow legacy grading aliases or bare BBCE scope for explicit %s', itemType => {
    const result = resolve('authenticationCompany', { title: `${BOX} BBCE`, itemType, gradingCompany: 'Topps' });
    expect(result).toMatchObject({ state: 'missing', source: null, originalValue: 'Unknown', value: 'Unknown' });
  });
  it('does not extend manufacturer rejection outside actual unopened scope', () => {
    expect(resolve('authenticationCompany', { title: 'Rickey Henderson card', itemType: 'single_card', authenticationCompany: 'Topps' }))
      .toMatchObject({ state: 'resolved', source: 'metadata', originalValue: 'Topps', value: 'Topps' });
  });
  it.each(['not BBCE', 'maybe BBCE', 'BBCE?'])('does not turn uncertain title authentication into a company: %s', claim => {
    expect(resolve('authenticationCompany', { title: `${BOX} ${claim}` }).state).not.toBe('resolved');
  });
  it('distinguishes an unsupported legacy company object from a missing company', () => {
    expect(resolve('authenticationCompany', { title: `${BOX} BBCE`, itemDetails: { gradingCompany: { value: 'PSA' } } }))
      .toMatchObject({ state: 'ambiguous', source: null });
  });
});

describe('established Sports Card serial and FASC evidence', () => {
  it.each(['serial numbered', 'serially-numbered'])('retains safe explicit title status %s without requiring a numerical serial', status => {
    expect(resolve('serialNumbered', { title: `1980 Topps Rickey Henderson #482 ${status}` }))
      .toMatchObject({ state: 'resolved', source: 'title', originalValue: 'Unknown', value: 'Yes' });
  });
  it.each([50, '50'])('retains positive structured printRun %s while preserving its display', printRun => {
    expect(resolve('serialNumbered', { title: 'Rickey Henderson card', itemDetails: { printRun } }))
      .toMatchObject({ state: 'resolved', source: 'metadata', originalValue: '50', value: '50' });
  });
  it.each(['0', '-50', '1.5', 'maybe 50', '50 cards printed'])('does not guess malformed or prose printRun %s', printRun => {
    expect(resolve('serialNumbered', { title: 'Rickey Henderson card', itemDetails: { printRun } }).state).not.toBe('resolved');
  });
  it.each(['maybe serial numbered', 'serial numbered?', 'reference serial numbered', 'serial numbered style'])('does not infer uncertain title status %s', status => {
    expect(resolve('serialNumbered', { title: `Rickey Henderson card ${status}` }).state).not.toBe('resolved');
  });
  it.each([
    ['FASC', 'Yes'], ['from a sealed case', 'Yes'], ['not FASC', 'No'], ['not from a sealed case', 'No'],
  ])('retains established title FASC grammar %s', (claim, value) => {
    expect(resolve('fromASealedCase', { title: `${BOX} ${claim}` }))
      .toMatchObject({ state: 'resolved', source: 'title', originalValue: 'Unknown', value });
  });
  it.each(['maybe FASC', 'FASC?', 'reference FASC', 'not sure if FASC'])('does not guess uncertain FASC %s', claim => {
    expect(resolve('fromASealedCase', { title: `${BOX} ${claim}` }).state).not.toBe('resolved');
  });
  it('preserves opposing structured FASC instead of replacing it with an affirmative title', () => {
    expect(resolve('fromASealedCase', { title: `${BOX} FASC`, fromASealedCase: 'No' }))
      .toMatchObject({ state: 'conflicted', source: null, originalValue: 'No', value: 'No' });
  });
  it('does not apply title serial/FASC grammar to generic description prose', () => {
    const patch = { title: BOX, description: 'Some cards are serial numbered; reference FASC boxes are pictured.' };
    expect(resolve('serialNumbered', patch)).toMatchObject({ state: 'missing', value: 'Unknown' });
    expect(resolve('fromASealedCase', patch)).toMatchObject({ state: 'missing', value: 'Unknown' });
  });
});

describe('Sports Card product-name originals and DTO bounds', () => {
  it.each([
    { itemDetails: { productName: 'Topps Traded' } },
    { fullItemDetails: JSON.stringify({ productName: 'Topps Traded' }) },
    { localizedAspects: [{ name: 'Product Name', value: 'Topps Traded' }] },
    { itemDetails: { productTitle: 'Topps Traded' } },
  ])('preserves supported product-name originals %j', patch => {
    expect(resolve('productName', { title: BOX, ...patch }))
      .toMatchObject({ state: 'resolved', source: 'metadata', originalValue: 'Topps Traded', value: 'Topps Traded' });
  });
  it('retains opposing nested product-name originals', () => {
    const result = resolve('productName', { title: BOX, itemDetails: { productName: 'Topps Traded' }, rawMetadata: { productName: 'Topps Tiffany' } });
    expect(result).toMatchObject({ state: 'conflicted', source: null, value: 'Topps Traded' });
    expect(result.observations.some(o => o.raw === 'Topps Tiffany')).toBe(true);
  });
  it('never obtains productName from target-display fallback or title tokens', () => {
    const reader = createSportsCardComparisonResolver({ title: `${BOX} Topps Traded` }, `${BOX} Topps Traded`);
    expect(reader('productName', 'Topps Traded')).toMatchObject({ state: 'missing', originalValue: 'Unknown', value: 'Unknown' });
  });
  it.each(['manufacturer', 'productName'])('bounds transport strings for oversized %s without changing original records', field => {
    const text = 'x'.repeat(12000);
    const result = resolve(field, { title: BOX, itemDetails: { [field]: text } });
    expect(result).toMatchObject({ state: 'ambiguous', source: null });
    expect(result.originalValue.length).toBeLessThanOrEqual(4096);
    expect(result.value.length).toBeLessThanOrEqual(4096);
    expect(result.observations.every(o => o.value.length <= 512 && o.raw.length <= 512 && o.path.length <= 240)).toBe(true);
  });
});

describe('deciding shape and set-member scope barriers', () => {
  it.each(['grade', 'year', 'rookieCard', 'manufacturer'])('does not ignore nested deciding arrays for %s', field => {
    expect(resolve(field, { [field]: [['opposing supplied value']] })).toMatchObject({ state: 'ambiguous', source: null });
  });
  it.each([NaN, Infinity, -Infinity])('treats nonfinite deciding numbers %s as invalid', grade => {
    expect(resolve('grade', { grade })).toMatchObject({ state: 'ambiguous', source: null });
  });
  it('bounds cyclic and deeply nested deciding arrays without throwing', () => {
    const cyclic: unknown[] = []; cyclic.push(cyclic);
    let deep: unknown = '8';
    for (let i = 0; i < 12000; i++) deep = [deep];
    for (const grade of [cyclic, deep]) {
      expect(createSportsCardComparisonResolver({ grade }, TITLE)('grade')).toMatchObject({ state: 'ambiguous', source: null });
    }
  });
  it.each(['1980 Topps Complete Set includes PSA 7 Rickey Henderson', '1980 Topps Complete Set with graded PSA 7 Rickey Henderson card'])('does not turn included-card grading into whole-set title facts: %s', title => {
    for (const field of ['grade', 'gradingCompany', 'isGraded']) {
      expect(resolve(field, { title }).state).not.toBe('resolved');
    }
  });
  it('preserves independently supplied whole-set company and grading state', () => {
    const patch = { title: '1980 Topps Complete Set includes PSA 7 Rickey Henderson', isGraded: 'Yes', gradingCompany: 'SGC' };
    expect(resolve('isGraded', patch)).toMatchObject({ state: 'resolved', source: 'metadata', value: 'Yes' });
    expect(resolve('gradingCompany', patch)).toMatchObject({ state: 'resolved', source: 'metadata', value: 'SGC' });
  });
  it('does not promote arbitrary root provider productName as structured product identity', () => {
    expect(resolve('productName', { title: BOX, productName: 'provider listing headline' })).toMatchObject({ state: 'missing', value: 'Unknown' });
  });
});

describe('original named field semantics and physical provenance', () => {
  it.each([
    ['Print Run', 50, 'resolved'],
    ['Print Run', 0, 'ambiguous'],
    ['Serial Number', 1, 'ambiguous'],
  ])('uses the original %s field rather than its values path for %s', (name, value, state) => {
    const result = resolve('serialNumbered', { localizedAspects: [{ name, value: 'Unknown', values: [value] }] });
    expect(result.state).toBe(state);
    expect(result.source).toBe(state === 'resolved' ? 'metadata' : null);
  });

  it.each([
    ['Is Graded', 'isGraded'], ['Autograph', 'autograph'], ['Factory Sealed', 'factorySealed'],
  ])('maps every %s assessor witness back to the actual original value index', (name, field) => {
    const result = resolve(field, { localizedAspects: [{ name, value: 'Unknown', values: ['Yes'] }] });
    expect(result).toMatchObject({ state: 'resolved', source: 'metadata' });
    expect(result.observations.some(o => o.source === 'metadata' && o.raw === 'Yes' && o.path === 'localizedAspects[0].values[0]')).toBe(true);
    expect(result.observations.filter(o => o.source === 'metadata').every(o => !o.path.includes('structuredMetadata[2]') && !o.path.includes(`.${name}.`))).toBe(true);
  });

  it.each([
    { grade: '7' }, [{ grade: '7' }],
  ])('preserves the actual preexisting structuredMetadata path %j', structuredMetadata => {
    const result = resolve('grade', { structuredMetadata });
    const expected = Array.isArray(structuredMetadata) ? 'structuredMetadata[0].grade' : 'structuredMetadata.grade';
    expect(result.observations.some(o => o.source === 'metadata' && o.path === expected)).toBe(true);
    expect(result.observations.filter(o => o.source === 'metadata').every(o => o.path === expected)).toBe(true);
  });

  it.each([
    ['printRun', '50', 'resolved'], ['printRun', '0', 'ambiguous'], ['serialNumber', '1', 'ambiguous'],
  ])('retains original array index and numeric semantics for %s=%s', (field, value, state) => {
    const candidate = { structuredMetadata: [{ [field]: value }] };
    const before = JSON.stringify(candidate);
    const result = resolve('serialNumbered', candidate);
    expect(result).toMatchObject({ state, source: state === 'resolved' ? 'metadata' : null, originalValue: value });
    expect(result.observations.filter(o => o.source === 'metadata').map(o => o.path)).toEqual([`structuredMetadata[0].${field}`]);
    expect(JSON.stringify(candidate)).toBe(before);
  });

  it.each([
    [{ productName: 'Topps Traded' }, 'structuredMetadata.productName'],
    [[{ productName: 'Topps Traded' }], 'structuredMetadata[0].productName'],
    [[{}, { productName: 'Topps Traded' }], 'structuredMetadata[1].productName'],
  ])('preserves exact supplied product-name provenance in %j', (structuredMetadata, path) => {
    const result = resolve('productName', { structuredMetadata });
    expect(result).toMatchObject({ state: 'resolved', source: 'metadata', originalValue: 'Topps Traded', value: 'Topps Traded' });
    expect(result.observations.filter(o => o.source === 'metadata').map(o => o.path)).toEqual([path]);
  });
});
