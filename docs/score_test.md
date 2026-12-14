# Score test: do not write your own closeness score

Reference: O*NET 31.0 Related Occupations (expert-reviewed, 20 per occupation). Targets: 923 occupations. Measure: how many of O*NET's ten closest each score placed in its own top ten, averaged.

| Score | Found, out of 10 |
| --- | --- |
| activities, exact wording | 3.5 |
| activities, same O*NET group | 2.95 |
| JobBERT-v2 on titles only | 4.65 |
| all three combined | 4.11 |

For Personal Financial Advisors, O*NET's closest eight: Financial and Investment Analysts; Credit Counselors; Securities, Commodities, and Financial Services Sales Agents; Investment Fund Managers; Financial Risk Specialists; Loan Officers; Accountants and Auditors; Financial Managers.

- **activities, exact wording** put first: Loan Officers; Credit Counselors; Financial and Investment Analysts; Credit Analysts; Agents and Business Managers of Artists, Performers, and Athletes; Financial Risk Specialists; Tax Preparers; Claims Adjusters, Examiners, and Investigators.
- **activities, same O*NET group** put first: Loan Officers; Credit Counselors; Claims Adjusters, Examiners, and Investigators; Securities, Commodities, and Financial Services Sales Agents; Financial and Investment Analysts; Social and Community Service Managers; Credit Analysts; Advertising and Promotions Managers.
- **JobBERT-v2 on titles only** put first: Financial Managers; Insurance Sales Agents; Financial Risk Specialists; Credit Counselors; Personal Care Aides; Loan Officers; Investment Fund Managers; Securities, Commodities, and Financial Services Sales Agents.
- **all three combined** put first: Loan Officers; Credit Counselors; Financial and Investment Analysts; Credit Analysts; Financial Risk Specialists; Claims Adjusters, Examiners, and Investigators; Securities, Commodities, and Financial Services Sales Agents; Agents and Business Managers of Artists, Performers, and Athletes.

Conclusion: no score here reproduces the expert list. The run therefore uses O*NET's list itself for *near* and uses the scores only to suggest links and to show *similar* activities. A new score is tested here before it is trusted.
