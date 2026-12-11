-- Items saved before positions were clamped can sit in negative space, out of
-- scrolling reach. Bring them onto the board once, so reads needn't.
UPDATE `scrapbook` SET `x` = max(0, `x`), `y` = max(0, `y`), `mx` = max(0, `mx`), `my` = max(0, `my`);
