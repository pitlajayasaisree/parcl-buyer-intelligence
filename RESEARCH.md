# Buyer segmentation

Parcl buyers with at least one completed sale.

## Data

2,000 clients, 10,000 listings. 2,000 clients have a sold unit and are in the model. Available listings are excluded from investment totals. Age is as of 1 June 2025. Hyphen dates are day-month-year. Slash dates are month-day-year. Duplicate client ids removed: 0.

## Method

Model features: age, satisfaction, loan flag, investment-purpose flag, company flag, log total investment, property count, log average purchase price, days between first and last purchase, office share. Standardized to mean 0 and variance 1.

Country, region, and referral channel are filters only. They are not in the distance calculation.

K-Means for k = 2 to 8, eight restarts, lowest inertia kept. Selected k is the highest silhouette. Average-linkage hierarchical clustering is cut at the same k and compared with the adjusted Rand index.

## Model choice

| k | Inertia | Silhouette |
| --- | ---: | ---: |
| 2 | 17,644 | 0.114 |
| 3 | 15,740 | 0.132 |
| 4 | 14,301 | 0.140 |
| 5 | 13,331 | 0.142 |
| 6 | 12,465 | 0.128 |
| 7 | 11,488 | 0.149 |
| 8 | 11,083 | 0.149 |

Selected k = 7. Silhouette = 0.149. Adjusted Rand against hierarchical clustering = 0.070.

Hierarchical clustering does not match these groups. K-Means is the model used in the dashboard.

Silhouette is low. Age and price overlap across groups. The split is mostly loan, purpose, company, price, and how many units they bought.

## Segments

### Cash Home Buyers

497 buyers (24.9%). Avg age 55.0. Loan 0.0%. Companies 0.0%. Investment purpose 0.0%. Satisfaction 3.09 / 5. Avg properties 3.7. Avg invested $1,361,835. Avg purchase $374,844. Avg span 369 days.

Home purpose. No loan on any record.

### Global Investors

379 buyers (18.9%). Avg age 53.8. Loan 40.1%. Companies 0.0%. Investment purpose 100.0%. Satisfaction 2.98 / 5. Avg properties 3.6. Avg invested $1,283,043. Avg purchase $357,704. Avg span 369 days.

Investment purpose on every record.

### Short-Cycle Buyers

353 buyers (17.6%). Avg age 52.8. Loan 38.2%. Companies 0.0%. Investment purpose 32.0%. Satisfaction 2.97 / 5. Avg properties 3.4. Avg invested $1,238,231. Avg purchase $363,304. Avg span 6 days.

First and last purchase are a few days apart.

### Financed Home Buyers

328 buyers (16.4%). Avg age 55.5. Loan 100.0%. Companies 0.0%. Investment purpose 0.0%. Satisfaction 2.93 / 5. Avg properties 3.7. Avg invested $1,301,820. Avg purchase $354,938. Avg span 369 days.

Home purpose. Loan on every record.

### Value Buyers

291 buyers (14.6%). Avg age 56.8. Loan 21.3%. Companies 0.0%. Investment purpose 24.4%. Satisfaction 3.09 / 5. Avg properties 3.3. Avg invested $848,346. Avg purchase $260,756. Avg span 311 days.

Lowest average purchase price.

### Corporate Buyers

102 buyers (5.1%). Avg age 46.5. Loan 42.2%. Companies 100.0%. Investment purpose 34.3%. Satisfaction 3.05 / 5. Avg properties 3.6. Avg invested $1,240,326. Avg purchase $345,481. Avg span 280 days.

All company records. Unit count is close to individual buyers.

### Portfolio Buyers

50 buyers (2.5%). Avg age 63.4. Loan 32.0%. Companies 2.0%. Investment purpose 34.0%. Satisfaction 3.46 / 5. Avg properties 7.3. Avg invested $2,403,428. Avg purchase $330,551. Avg span 365 days.

Highest unit count and highest total spend.

The brief listed global investors, first-time buyers, corporate buyers, and luxury investors. Global investors and corporate buyers are separate groups here. There is no young first-time group. Most ages are mid-50s. The high unit count is the portfolio group, not a higher price band.

## Use

Filter by country, region, purpose, and client type before reading a local mix. California and England do not have the same segment shares.

## Limits

Satisfaction is one score. Income is not in the file. Names were assigned from the group averages after clustering.
