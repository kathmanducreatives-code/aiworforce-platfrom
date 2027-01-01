# The first ten companies: what we know and what is still open

Run by the owner on 31 December 2026 at `0eaecd80`. This page uses the totals the owner sent, the code and public pages. The paid answers stay on the owner's computer. **Nothing here is a human judgment**: whether a claim is useful has not been judged yet.

## Totals

| | Today | With Alexandria |
|---|---|---|
| Claims shown | 5 | 8 |
| Companies with at least one claim | 3 of 10 | the same 3 |
| Danuser (c02, fits the profile) | 3 | 5 |
| Trumpf (c04, does not fit the profile) | 1 | 2 |
| Websites found | 9 | 8 |

- Alexandria's path starts from everything today's path found. So "more claims" was the only possible direction. What counts is whether the 3 extra ones are true, new and useful.
- None of the 7 companies without a claim got one.
- One of the 3 extra claims is about a company outside the customer profile.

## Which provider helped

| Provider | Result |
|---|---|
| PredictLeads | All 3 extra claims. It is the only bought source of claims in this part. Events or job openings: `evaluate.ts` shows it |
| CompanyEnrich | No website that today's path lacked, and the cause of the one lost. Free, but no gain here |
| Hirebase, Greenhouse, Lever, Ashby, Workable, SEC | Not asked about these ten, so nothing is known from this test |
| Apify | Part of both paths. No difference between them |

## Electromed (c09)

The company's 10-K gives `www.smartvest.com` as its address. On 1 January 2027 `electromed.com`, `www.electromed.com` and `electromed-usa.com` all led there.

In the test script, a website that today's path has can only be lost in one way: both paths have an address, and the two differ (`two_different_addresses`). The script then keeps neither. That is right for two companies with one name, and wrong for one company with two addresses.

| The two addresses | Meaning |
|---|---|
| Both lead to smartvest.com | **Defect in our comparison** |
| CompanyEnrich's address belongs to somebody else | Right refusal |
| Today's address belongs to somebody else | Today's path is in doubt |

The public redirects make the first one likely. Only the stored answer can prove it, and `evaluate.ts` prints which one it is.

- **It is not in the product.** The comparison exists only in the test script.
- **Effect on the test:** without a website PredictLeads was never asked, so c09 says nothing about Alexandria's findings. Its website counts as missing, not as wrong.
- **Fix, not applied:** before refusing, look where both addresses lead, as `sameSite.ts` already does for the score. Applying it now would change the method in the middle of the test, and c09 would need answers that were never bought.

## Spending

169 credits at $0.002 are $0.338. With $0.041 of Apify that is **$0.379**, as reported. $0.0405 of Apify is exactly ten lookups at the published price.

Still to compare with the accounts: Firecrawl should show about 7,884 (8,053 less 169). If the script still holds credits for an unclear request, the balance may be higher by that amount.

## What the first ten can still decide

`evaluate.ts` puts every possible set of judgments through the real score. With 3, 1 and 1 claims today and 2 and 1 more with Alexandria:

- **"Go on" is out of reach.** At most 2 companies can have something useful only with Alexandria, and the rule needs at least 6 with none the other way.
- The cost limit is open. If all 8 claims are useful, one costs $0.047. That passes only if today's path alone used about 39 credits or more.
- Each extra claim cost about $0.08 to $0.10, whether useful or not.

## The other twenty: not now

1. The rule needs at least 6 clear gains in 30. None of the 7 companies without a claim became one. If the others behave alike, the chance of 6 among 14 such companies is about 4%, and 10% even if all twenty could gain. This is a rough estimate from few companies.
2. The Electromed case should be settled first, or the same thing can hide other companies.
3. The allowed maximum for the twenty is 880 credits and $0.52 of Apify, about $2.28. At the pace of the first ten it would be about $0.76. The money is small; the answer would most likely be "too close to call".
4. The $0.30 limit for Apify does not cover it.

**What would change this:** the two judges find at least 2 of the 3 extra claims true and useful, **and** the evaluation shows that our own rules or the lost website, not missing data, kept the other companies empty. Then the better next step is a small new test with the fix, on companies that fit the profile, with its own approval.
