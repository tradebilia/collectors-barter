import { describe, expect, it } from 'vitest';
import { isUsCoinDenominationCountry, isUsCoinOneCentDenomination, usCoinCentTitleValues, usCoinCentTitleValue } from './testAiCoinDenomination';

describe('exact U.S. one-cent denomination policy', () => {
  it.each(['United States', 'US', 'U.S.', 'USA', 'U.S.A.', 'United States of America'])('recognizes country %s', country => {
    expect(isUsCoinDenominationCountry(country)).toBe(true);
    expect(isUsCoinOneCentDenomination('Small Cent', country)).toBe(true);
  });
  it.each(['1c', '1 c', '1¢', '1 cent', '1 cents', '1.00 cent', 'one cent', 'Cent', 'Penny', 'Small Cent', 'Small-Cent', '1 penny'])('recognizes only exact alias %s', value => {
    expect(isUsCoinOneCentDenomination(value, 'United States')).toBe(true);
  });
  it.each(['2c', '5c', '10c', '25c', '50c', '0.5c', '1/2 cent', 'half cent', 'Large Cent', '$1', '1', '1d', 'Dollar', '1 Onza', 'small cent replica', 'not one cent', 'century', 'penny stock', 'Small Cents', 'Unknown', ''])('does not alias %s', value => {
    expect(isUsCoinOneCentDenomination(value, 'United States')).toBe(false);
  });
  it.each(['', 'Unknown', 'Canada', 'United Kingdom', 'Mexico', 'United States Territory'])('does not apply U.S. aliases to %s', country => {
    expect(isUsCoinOneCentDenomination('1c', country)).toBe(false);
    expect(usCoinCentTitleValues('1886 Cent Penny 1c', country)).toEqual([]);
  });
});

describe('independent amount-preserving cent title evidence', () => {
  it('prefers the explicit compact title amount without losing redundant words', () => {
    const title = '1886 Indian Head Cent Penny 1c - Scarce Variety 2 - Cleaned Raw Coin';
    expect(usCoinCentTitleValues(title, 'US')).toEqual(['Cent', 'Penny', '1c']);
    expect(usCoinCentTitleValue(title, 'US')).toBe('1c');
  });
  it.each(['2c', '5 cents', '10c', 'half cent', '1/2 cent', '1 1/2 cents', '0.5c', 'Large Cent'])('retains contrary complete witness %s', value => {
    expect(usCoinCentTitleValues(`1886 Indian Head ${value} Raw`, 'US')).toEqual([value]);
    expect(isUsCoinOneCentDenomination(usCoinCentTitleValue(`1886 Indian Head ${value} Raw`, 'US'), 'US')).toBe(false);
  });
  it.each(['1cert', 'century', 'acent', 'pennystock', '1cX', 'cert 1c999', 'CentPenny'])('does not extract embedded token %s', value => {
    expect(usCoinCentTitleValues(value, 'US')).toEqual([]);
  });
  it('retains multiple contrary title amounts rather than salvaging a matching one', () => {
    expect(usCoinCentTitleValues('Indian Head Cent 1c versus 2c', 'US')).toEqual(['Cent', '1c', '2c']);
  });
});

describe('complete word and Penny amount controls', () => {
  it.each(['2 Penny', 'Half Penny', 'Twenty Cent', '1/2 Penny', '0.5 Penny', 'Fifty Cents', 'Hundred Cents'])('retains %s without accepting the bare word', value => {
    expect(usCoinCentTitleValues(`1886 ${value} Raw`, 'US')).toEqual([value]);
    expect(isUsCoinOneCentDenomination(value, 'US')).toBe(false);
  });
});
