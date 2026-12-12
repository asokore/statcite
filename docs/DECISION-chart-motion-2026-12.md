# Decision: charts may animate

A-090, recorded 2026-12-12.

## The ruling

On 12 December 2026 the owner ruled that animated and interactive charts help the people who use them. The design lab playbook rule C37 now allows a chart to draw in on first view and to make short transitions between states. It sets five conditions:

1. The finished chart is the default. A script resets it to animate only after it has confirmed the chart is on screen, so a trigger that never fires leaves the whole chart showing.
2. Reduced motion, or the pause control, shows the finished chart at once.
3. An animation runs for about a second. The table twin, the summary and keyboard reading never wait for it.
4. Animation never stands in for small multiples where people analyse change over time.
5. Uncertainty is never animated.

Source: `C:\dev\design-lab\docs\playbook\PLAYBOOK.md`, rule C37, design-lab commit 4789f46.

## What it changes here

Nothing yet. statcite.com draws no data charts, so no chart library on the site has its animation switched off under the old rule. The site's own motion rules in `docs/design/DESIGN-SYSTEM.md` cover the homepage orbit and the scroll ruler, and they stand as written.

A chart added to statcite.com later may animate under the five conditions above.
