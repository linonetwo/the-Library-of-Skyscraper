import { useState } from 'react';
import './code-arena.css';

export default function CodeArena() {
  const [report, setReport] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState('');
  async function load(file?: File) {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const card = data.card ?? data;
      if (card.schema !== 'practice-card/1' || card.status !== 'practice-only' || !['synthetic', 'authority'].includes(card.evidenceClass) || !Number.isInteger(card.normalizedAcceptedUnits) || card.normalizedAcceptedUnits < 0 || !Number.isInteger(card.deliveryFraction?.numerator) || !Number.isInteger(card.deliveryFraction?.denominator) || card.deliveryFraction.denominator <= 0 || ![0, 1].includes(card.safeReturnPoints) || card.maxPoints !== 5 || !(card.firstDeliveryTick === null || Number.isInteger(card.firstDeliveryTick))) throw new Error();
      setReport(card); setError('');
    } catch { setReport(null); setError('无法识别练习成绩卡。请选择裁判导出的 practice-only JSON。'); }
  }
  const fraction = report?.deliveryFraction as {numerator: number; denominator: number} | undefined;
  return <main className="code-arena">
    <nav><a href="/">← 返回竞技场</a><span>CODE ARENA / TRAINING</span></nav>
    <header><div><p className="ca-kicker">CA-01 · ARCHIVE RELAY</p><h1>藏签接力</h1><p className="ca-lead">写下搬运员的规则，让散落在书库的藏签回到基地。</p><span className="ca-badge">公开训练 · 不入榜</span></div><div className="ca-seal">藏<br/><small>签接力</small></div></header>
    <section className="ca-route" aria-label="任务路线"><div><span>01</span><strong>书库 · 东</strong><small>选择仍有库存的目标</small></div><b>→</b><div><span>02</span><strong>搬运员</strong><small>取货、返航，注意血量</small></div><b>→</b><div><span>03</span><strong>档案馆基地</strong><small>权威确认入库才计分</small></div></section>
    <div className="ca-columns"><section><p className="ca-kicker">MISSION BRIEF / A</p><h2>修好第一段旅程</h2><p>起始策略有两个缺陷：部分货物永远等不到装满，目标耗尽后仍追着旧目标。修改 TypeScript 规则，让搬运员及时带货回家，并重新选择有库存的书库。</p><ol><li>打开规则工作台，编辑完整项目。</li><li>在训练局预跑并发布规则，再用相同输入比较结果。</li><li>导入裁判导出的练习成绩卡，查看实际入库。</li></ol><a className="ca-button" href="/?view=rules">打开 AI 规则工作台 →</a><p className="ca-note">进入后选择或创建训练局，在 AI 规则工作台编辑项目。赛题专用起始项目与重置尚未接入。</p><hr/><p className="ca-kicker">NEXT / B</p><h3>让选路策略可以替换</h3><p>从自己的 A 出发，保持撤退与交付行为，将下一座书库的选择独立成策略。正式 A/B 封存和评测尚未开放。</p></section>
    <aside><p className="ca-kicker">PRACTICE RECORD</p><h2>练习成绩</h2>{report ? <div className="ca-result"><span>已入库</span><strong>{String(report.normalizedAcceptedUnits)}</strong><p>交付分 {fraction?.numerator}/{fraction?.denominator} · 安全返库 {String(report.safeReturnPoints)}/1</p><p>首次入库 tick：{report.firstDeliveryTick == null ? '尚无' : String(report.firstDeliveryTick)}</p><small>证据类型：{report.evidenceClass === 'synthetic' ? '人工构造 / 非模型运行' : String(report.evidenceClass)} · 仅供练习</small></div> : <div className="ca-empty"><strong>等待第一份成绩</strong><p>导入练习成绩卡后，这里会显示裁判记录的入库与安全返库结果。</p></div>}<label className="ca-upload">导入成绩卡 JSON<input type="file" accept="application/json,.json" onChange={e => void load(e.target.files?.[0])}/></label>{error && <p role="alert">{error}</p>}<p className="ca-note">练习卡满分 5 分。意图不等于成功；只有权威落账的入库才计入成绩。</p></aside></div>
  </main>;
}
