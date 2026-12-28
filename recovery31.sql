-- Run only on an isolated restored copy, in one transaction with the restored schema selected.
DELETE FROM sessions;
DELETE FROM invites;
UPDATE firms SET paused=1;
DELETE FROM op_records WHERE kind IN ('connector','partnerRequest','wa33');
UPDATE crew_control SET enabled=0;
UPDATE flows SET status='Paused' WHERE status='Published';
UPDATE deliveries SET status='Review' WHERE status IN ('Pending','Sending');
UPDATE turns SET delivery='Review' WHERE delivery IN ('Pending','Sending');
UPDATE threads SET due=NULL;
-- Re-establish portal consent after recovery and preserve old approval records for review.
DELETE FROM partner_links WHERE provider='ThePropertyPillar';
DELETE FROM op_records WHERE kind IN ('sso37','portalSession38');
UPDATE op_records SET kind='restore38-' || kind || '-' || CAST(id AS TEXT)
 WHERE kind IN ('finance37','feedback37','delete37','job37','case39');
-- Keep finance work and connection credentials quarantined for review.
UPDATE op_records SET kind='restore-finance3-' || kind || '-' || CAST(id AS TEXT)
 WHERE kind IN ('finance3Job','finance3Connection','finance3Mapping','paymentRefund3');
