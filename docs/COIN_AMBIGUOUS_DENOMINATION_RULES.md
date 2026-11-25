# Coin denomination rules for ambiguous bare numbers

## Purpose

A bare numeric denomination such as `1`, `1.00`, or `10` does not identify a coin's unit by itself. The matching system must not silently convert a bare number into dollars, pesos, cents, euros, ounces, or another unit unless the country, date, series, and independent listing evidence support that interpretation.

These rules apply to coin metadata parsing, metadata comparison, ranking awards, declared-identity conflict checks, source admission, and visual-review prompts. They do not authorize a catalogue identity or valuation by themselves.

## Core policy

1. **Preserve the original text.** Store the exact denomination text and the parsed numeric component separately. For example:
   - `1` → `inputNumber: "1"`, `unitBasis: null`
   - `1 Onza` → `inputNumber: "1"`, `unitBasis: "onza_troy"`
   - `$1` → `inputNumber: "1"`, `unitBasis: "dollar"`

2. **Keep face value and weight separate.** A monetary denomination belongs in `faceValue`; an ounce statement belongs in `weight`. A weight-only coin must not receive a fabricated monetary face value.

3. **Explicit units outrank bare numbers.** `1 Peso`, `1 Dollar`, `1 Euro`, `1 Euro Cent`, `1 Onza`, and `1 oz` are unit-bearing evidence. A bare `1` is not.

4. **Do not infer a unit from country alone.** Country is a search and comparison scope, not sufficient proof of denomination. The same country may issue multiple coins with the same numeric amount but different units, eras, or object classes.

5. **Use context to resolve or rank, not manufacture.** Year, series, design, composition, mint, inscription, and object type may support a candidate interpretation. They must not create a unit where the listing contains no reliable unit evidence unless the rule is explicitly approved, country-scoped, and all prerequisites are present.

6. **Contradictions are ambiguous or conflicting.** If the title says `1 Peso` but structured metadata says `1 Onza`, preserve both observations and fail closed for automatic identity. Do not choose the first parser result.

7. **Visual review does not repair contradictory metadata automatically.** Visual evidence can confirm or reject a candidate, but it must not be used to overwrite structured denomination evidence without a recorded, auditable normalization decision.

## Evidence levels

### Level A: explicit unit evidence

Examples include `peso`, `pesos`, `nuevo peso`, `dollar`, `$`, `cent`, `euro`, `euro cent`, `onza`, `oz`, `ounce`, `sol`, and other approved unit terms. The parser should record the unit, source location, and confidence.

### Level B: explicit contextual series evidence

Examples include `Libertad`, `Loonie`, `Roosevelt Dime`, `Euro Cent`, or a documented national series. This evidence can narrow a candidate interpretation, but it does not replace an explicit unit unless a country-and-series rule is approved and all required confirmations are available.

### Level C: supporting metadata

Year, country, composition, mint mark, issuer, design, and object type can rank plausible interpretations and help detect conflicts. They cannot independently turn a bare number into a unit.

### Level D: bare numeric evidence

A bare number is retained as unresolved numeric evidence. It may match another bare number only when the target and candidate have the same country/issuer, compatible era, compatible object type, and no competing unit evidence. It must not match a unit-bearing denomination merely because the numeric amount is equal.

## Resolution statuses

Every denomination interpretation should have one of these statuses:

- **`explicit_match`**: target and candidate carry compatible explicit units and amounts.
- **`contextual_match`**: a country-scoped, series-scoped rule resolves the interpretation and all required confirmations are present.
- **`bare_numeric_match`**: both sides are bare numeric values and no competing unit evidence exists; this is a limited comparison match, not a unit inference.
- **`candidate_only`**: context suggests an interpretation, but catalogue or listing confirmations are incomplete.
- **`ambiguous`**: two or more plausible units, eras, series, or object classes remain.
- **`explicit_conflict`**: target and candidate explicitly identify incompatible units or amounts.
- **`unknown`**: insufficient evidence to compare.

Only `explicit_match`, qualifying `contextual_match`, and safe `bare_numeric_match` may award denomination points. `candidate_only`, `ambiguous`, and `unknown` receive no denomination points. `explicit_conflict` may create a hard identity exclusion only where the existing category policy treats denomination conflict as hard.

## Mexico rules

### Mexico 1982 bare `1`

A Mexican coin dated 1982 with denomination `1` is **ambiguous** by default because at least two materially different interpretations are plausible:

- `1 Peso` circulation coin
- `1 Onza` silver Libertad bullion coin

The system must not normalize every Mexican 1982 `1` to either pesos or ounces.

### Mexico `1 Onza` Libertad interpretation

The system may resolve a candidate as `1 Onza` only when the listing contains sufficient independent evidence, preferably:

- explicit `Onza`, `Onzas`, `oz`, or `ounce` wording;
- Mexico/Mexican issuer context;
- Libertad or a recognized silver Libertad series signal;
- silver or `.999` composition evidence where available;
- a compatible issue year or dated type;
- no explicit peso, nuevo-peso, circulation, or contradictory face-value evidence.

For the reported candidate, `1982-MO Mexico Silver Libertad .999 Fine Silver 1 Onza`, the explicit `1 Onza` unit plus Libertad and silver context supports a contextual match to a target whose inventory convention stores the numeric denomination as `1` for that specific bullion target. The comparison must display the unit-bearing evidence, for example:

> Target: `1` — stored numeric inventory value; Mexico Libertad context
>
> Candidate: `1 Onza` — explicit title unit
>
> Result: `contextual match; weight basis preserved separately`

The implementation must not display the candidate as simply `1 Dollar`, `1 Peso`, or an unqualified monetary denomination.

### Mexico Peso controls

The following must remain distinct from `1 Onza`:

- `1 Peso`
- `1 Nuevo Peso`
- `1 Dollar`
- `2 Onzas`
- generic `1` without Libertad/weight evidence
- a circulation design or object type that contradicts bullion context

If the candidate says only `1` and the target is a Libertad `1 Onza`, the result should be `ambiguous` or `unknown`, not an automatic denomination match.

### Mexico era handling

Keep these contexts separate:

- old peso era;
- nuevo peso transition era;
- modern peso era;
- silver Libertad weight-only products.

The year alone must not select the currency era. A year is a required confirmation or ranking input, not a denomination unit.

## United States rules

- `1`, `1.00`, `1d`, `$1`, `1 Dollar`, and `one dollar` may be equivalent only inside a U.S. dollar context.
- A bare U.S. `1` remains ambiguous when the target could be a cent, dime, dollar, or bullion/weight product.
- `1 Cent`, `1 Dime`, `10 Cents`, `$0.10`, and `1 oz` remain separate unit-bearing forms unless a separately approved equivalence rule has explicit unit confirmation.
- Never convert bare `1` to dollar solely because the title contains `coin` or because the coin is silver.

## Canada rules

- `Loonie` is a recognized nickname for a particular Canadian one-dollar circulation design, not a universal alias for all Canadian dollar coins.
- `1 Dollar`, `1 CAD`, and `Loonie` may compare as equivalent only when the candidate is compatible with the documented circulation design and issuer context.
- Canadian bullion, commemoratives, Newfoundland issues, Province of Canada issues, and tokens must not inherit the Loonie alias from geography alone.
- A bare Canadian `1` remains unresolved unless explicit unit and compatible series evidence exist.

## Euro-area and France rules

- `1 Euro` and `1 Euro Cent` are always different denominations.
- `1 Cent`, `1 Euro Cent`, and a bare `1` must not be conflated.
- The national issuer remains relevant even though euro coins circulate across multiple countries.
- Cash introduction date and coin date are separate facts; neither may be substituted for the other.
- Common euro-family labels are search preferences only until returned type, issuer, year, unit, and object class are confirmed.

## Peru rules

- Preserve `sol`, `soles`, and historical `nuevo sol` wording as separate input representations until the relevant era is established.
- Do not infer a new exchange ratio from the 2015 naming change.
- `1 Sol` and historical wording variants may be candidates for the same monetary family only after issuer, date, inscription, and returned-record checks confirm the era.
- A bare `1` is not enough to choose between historical and modern wording.

## General historical-currency rules

- Currency transitions must be modeled as separate eras, not as a global numeric conversion.
- A change in wording does not automatically imply a change in value, and a change in value does not automatically imply a new title.
- Issuer, ruling authority, issuing entity, mint, and current geographic location are separate fields.
- A monarch name, mint name, or marketplace location must not independently establish issuer or currency.
- Unsupported historical mappings remain `reference_only` or `candidate_only` and cannot award automatic denomination points.

## Matching algorithm

The denomination comparator should follow this order:

1. Parse all candidate observations from structured metadata and title text without discarding competing observations.
2. Normalize spelling, punctuation, decimal formatting, fraction formatting, and language variants while preserving the original text.
3. Extract `amount`, `unitBasis`, `faceValue`, `weight`, `issuer`, `year`, `series`, `composition`, and `objectType` separately.
4. If either side contains contradictory explicit denomination observations, return `ambiguous` or `explicit_conflict`.
5. If both sides have explicit units, compare amount and unit within the applicable country/era rules.
6. If one side is explicit and the other is bare numeric, use a scoped contextual rule only when all required confirmations are present. Otherwise return `ambiguous` or `unknown`.
7. If both sides are bare numeric, allow only a limited `bare_numeric_match` when country/issuer, era, object type, and absence of competing units are compatible.
8. Award points only for an accepted comparison status. Record the exact witness, source, rule ID, and any unresolved fields.
9. Keep face-value and weight comparisons independent. A matching weight must not award face-value points.
10. Pass unresolved or ambiguous cases to visual review or manual review without converting them into hard exclusions unless an explicit contradiction exists.

## Required audit fields

Every normalized denomination observation should retain:

- `originalText`
- `parsedNumber`
- `unitBasis`
- `faceValue`
- `weight`
- `source` (`structured`, `title`, `visual`, or `catalogue`)
- `sourceField` or title span
- `countryOrIssuer`
- `year`
- `series`
- `objectType`
- `ruleId`
- `status`
- `unresolvedReasons`
- `competingInterpretations`

## Examples

| Target | Candidate | Expected result |
| --- | --- | --- |
| Mexico, 1982, Libertad, numeric `1` | `1982 Silver Libertad 1 Onza` | Contextual match; preserve weight basis; award denomination points only under the approved Libertad rule |
| Mexico, 1982, generic numeric `1` | `1982 Mexican 1` | Bare numeric or ambiguous; no automatic Onza inference |
| Mexico, 1982, `1 Onza` | `1982 Mexican 1 Peso` | Explicit conflict; no match |
| U.S., numeric `1` dollar target | `$1 Morgan Dollar` | Match within the existing U.S. dollar rule |
| U.S., numeric `1` | `1 Dime` | Ambiguous or conflict depending on target unit; never dollar by default |
| Canada, `1 Dollar` Loonie | `Canadian Loonie` | Match only with compatible Loonie design/issuer context |
| Canada, bare `1` | Canadian bullion `1 oz` | No face-value match; weight remains separate |
| France, `1 Euro` | `1 Euro Cent` | Explicit conflict |
| Peru, `1` | `1 Sol` | Bare-to-explicit match only after country/era confirmations; otherwise ambiguous |

## Implementation recommendation

Replace isolated country-specific aliases with a versioned denomination-rule registry. Each rule should declare:

- `ruleId`
- country/issuer scope
- date/era scope
- accepted unit aliases
- whether the rule covers face value, weight, or both
- required series/composition/object confirmations
- allowed comparison statuses
- disallowed competing units
- evidence and catalogue confirmation requirements

The registry should be conservative by default. Adding a country rule should require positive regressions, incompatible-unit controls, bare-number ambiguity controls, and category isolation tests before it can award points or influence valuation eligibility.
