# Tradebilia requirements

## Existing application

Preserve the existing React, Express, tRPC, database, marketplace adapters, trade flow, categories, design, and repository history. This document records the requirements affected by the current repair; it is not a replacement specification for unrelated features.

## Visual identity and market use

A newly completed Sports Card comparison must return one final visual identity decision: **Match**, **No Match**, or **Inconclusive**. The visual panel must display that decision independently of the final pricing destination. Explanatory difference wording must not produce a second conflicting visual identity decision.

Same-identity holder style, label layout, extra non-conflicting descriptive label text, framing, cropping, and lighting are presentation differences, not material conflicts. Different card identity, number, actual issue year, grader, grade, designation, signature, printing, edition, set, lot, or graded/raw state remain material blockers. Missing, malformed, contradictory, or failed deciding evidence must remain inconclusive and cannot be admitted through a high metadata score.

Use the same structured decision through Sports Card sources, including eBay Active, eBay Sold-Comps, and Goldin. Preserve it across DTOs, candidate display, signed source facts, verification, market normalization, and valuation. Normalization must preserve verified optional source facts such as listing type and endpoint so a valid approval is not lost during reconstruction. Client-supplied changes cannot create server identity approval or change signed evidence.

A verified matching completed sale within 365 days may enter valuation subject to existing financial and identity safeguards. Matching older completed sales belong to Historic Market Context, not current value. Active listings remain current-market context, never completed-sale valuation. Comics Original Art retains its existing no-visual-comparison policy. Legacy records may keep their compatibility handling; they must not be shown as new final AI decisions without an actual response.

## Marketplace retrieval and metadata

Successful eBay Active retrieval must retain and display every unique listing through the existing population ledger, including held candidates; overlapping query observations must not inflate the listing count. A capped top-level selection is not the full display population. Text-evidence helpers must receive normalized candidates, not asserted raw provider objects. Unsupported object-valued metadata is not identity evidence and must not erase valid neighboring manufacturer or grade facts.

Preserve OPC/O-Pee-Chee equivalence and the Basketball/Hockey-only adjacent-season-year exception. Genuine manufacturer, sport, identity, grading, lot, and other material conflicts remain excluded from market use. Listing visibility does not itself establish a visual match, Current Market Context admission, or completed-sale valuation.

## Safety and delivery

Every non-trivial correction requires automated regression coverage. Double-check the real route, signed transport, normalization, valuation, and rendered UI, not only a narrow helper. Do not write to the shared database, run migrations or seeds, switch repositories, push to public GitHub, publish, or change production domains for this repair. Save a dated, checked, unpublished WebDev checkpoint; the user decides when to publish.
