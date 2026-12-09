/* Hot-plug exam bank when /api/exam_bank returns items */
async function g5l10LoadExamBank() {
  const res = await fetch('/api/exam_bank');
  if (!res.ok) return { ready: false, items: [] };
  return res.json();
}
