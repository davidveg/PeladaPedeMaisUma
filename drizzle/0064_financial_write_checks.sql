CREATE TABLE IF NOT EXISTS financial_write_checks (
  violation INTEGER NOT NULL CONSTRAINT financial_write_conflict CHECK (violation = 0)
);

ALTER TABLE financial_movements ADD COLUMN payment_idempotency_key TEXT;

UPDATE financial_movements AS target
SET payment_idempotency_key = expense.payment_idempotency_key
FROM financial_expenses AS expense
WHERE expense.payment_idempotency_key IS NOT NULL
  AND target.id = (SELECT m.id FROM financial_movements m
    WHERE m.scope_id=expense.scope_id AND m.expense_id=expense.id ORDER BY m.rowid DESC LIMIT 1)
  AND target.payment_idempotency_key IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS financial_movement_expense_operation_unique
ON financial_movements(scope_id,payment_idempotency_key)
WHERE payment_idempotency_key IS NOT NULL;
