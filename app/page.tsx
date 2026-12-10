"use client";

import { useState } from "react";
import ReportSections from "./report-sections";
import { ArrowUpRight, CalendarDays, ChartPie, ChevronDown, Download, FileChartColumn, Search, UserRound, UsersRound, ContactRound } from "lucide-react";

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
const series = [
  { name: "RM", color: "#8c80f5", values: [67, 56, 92, 64, 90, 16] },
  { name: "DFT", color: "#62c7b5", values: [22, 86, 2, 60, 75, 86] },
  { name: "Flexar", color: "#ff9f9f", values: [39, 72, 84, 13, 76, 71] },
];
const bars = [[63, 13, 49, 73, 96, 75], [12, 21, 44, 81, 31, 44], [94, 9, 35, 34, 79, 63]];
const summary = [
  { label: "Total Employees", value: "5,425", change: "2.1%", icon: UsersRound },
  { label: "Active Employees", value: "5,020", change: "1.8%", icon: ContactRound },
  { label: "Total Trainees", value: "10", change: "0.6%", icon: UsersRound },
  { label: "Average QA Score", value: "98.45 %", change: "2.5%", icon: FileChartColumn },
  { label: "Attrition Rate", value: "12 %", change: "0.2%", icon: UsersRound },
];
const exits = [{ name: "Career growth", value: 42, color: "#326b9f" }, { name: "Personal reasons", value: 28, color: "#73bdc7" }, { name: "Relocation", value: 18, color: "#9990ed" }, { name: "Other", value: 12, color: "#ffc4ac" }];

function Chart({ type, period }: { type: "line" | "bar"; period: string }) {
  const shift = ["Daily", "Weekly", "Monthly", "Yearly"].indexOf(period) * 3;
  const labels = period === "Daily" ? months : period === "Weekly" ? ["W1", "W2", "W3", "W4", "W5", "W6"] : period === "Monthly" ? ["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] : ["2021", "2022", "2023", "2024", "2025", "2026"];
  const x = (i: number) => 38 + i * 91;
  const y = (value: number) => 175 - value * 1.5;
  return <><svg className="performance-chart" viewBox="0 0 520 204" role="img" aria-label={`${period} QA performance ${type} chart`}>
    <defs>{series.map(s => <linearGradient id={`area-${s.name}`} key={s.name} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={s.color} stopOpacity=".27"/><stop offset="100%" stopColor={s.color} stopOpacity=".03"/></linearGradient>)}</defs>
    {[0, 20, 40, 60, 80, 100].map(v => <g key={v}><line x1="38" x2="493" y1={y(v)} y2={y(v)} className="gridline"/><text x="31" y={y(v) + 3} textAnchor="end">{v}</text></g>)}
    {labels.map((label, i) => <g key={label}><line x1={x(i)} x2={x(i)} y1="25" y2="175" className="gridline"/><text x={x(i)} y="193" textAnchor="middle">{label}</text></g>)}
    {type === "line" ? series.map(s => { const points = s.values.map((v, i) => `${x(i)},${y(Math.min(99, v + shift))}`).join(" ");return <g key={s.name}><polygon points={`38,175 ${points} 493,175`} fill={`url(#area-${s.name})`}/><polyline points={points} fill="none" stroke={s.color} strokeWidth="1.8"/>{s.values.map((v,i)=><circle key={i} cx={x(i)} cy={y(Math.min(99,v+shift))} r="2.2" fill="white" stroke={s.color}/>)}</g>}) : series.map((s, j) => bars[j].map((v, i) => <rect key={`${j}-${i}`} x={x(i)-17+j*13} y={y(Math.min(99,v+shift))} width="12" height={175-y(Math.min(99,v+shift))} fill={s.color}/>))}
  </svg><div className="chart-legend">{series.map(s=><span key={s.name}><i style={{background:s.color}}/>{s.name}</span>)}</div></>;
}

export default function DashboardPage() {
  const [period, setPeriod] = useState("Daily");
  const [range, setRange] = useState("Dec. 1 - 31, 2026");
  const [query, setQuery] = useState("");
  const visible = summary.filter(s=>s.label.toLowerCase().includes(query.toLowerCase()));
  function exportReport() {
    const csv = ["Metric,Value,Period", ...summary.map(s=>`"${s.label}","${s.value}","${range}"`)].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a"); link.href = url; link.download = "organization-overview.csv"; link.click(); URL.revokeObjectURL(url);
  }
  return <div className="dashboard-shell">
    <header className="topbar"><a href="#" className="identity" aria-label="Telenet Central Admin"><span className="wordmark">T<span>E</span>LENET<i/></span><span className="brand-divider"/><span className="brand-caption">Central Admin</span></a><label className="search"><Search size={13}/><input placeholder="Search metrics..." aria-label="Search metrics" value={query} onChange={e=>setQuery(e.target.value)}/></label><div className="profile"><div className="profile-avatar"><UserRound size={20}/></div><div><strong>Brix Lampago</strong><small>View-only admin</small></div><ChevronDown size={13}/></div></header>
    <main><section className="page-heading"><div><h1>Organization Overview</h1><p>Monitor workforce and operational performance.</p></div><div className="page-actions"><label className="date-range"><CalendarDays size={13}/><select aria-label="Report date range" value={range} onChange={e=>setRange(e.target.value)}><option>Dec. 1 - 31, 2026</option><option>Nov. 1 - 30, 2026</option><option>Oct. 1 - 31, 2026</option></select><ChevronDown size={12}/></label><button className="export-button" onClick={exportReport}><Download size={14}/>Export Report</button></div></section>
    <section aria-labelledby="summary-title"><div className="section-heading"><h2 id="summary-title">Performance summary</h2><div className="period-tabs" aria-label="Chart interval">{["Daily","Weekly","Monthly","Yearly"].map(p=><button key={p} aria-pressed={period===p} className={period===p ? "selected" : ""} onClick={()=>setPeriod(p)}>{p}</button>)}</div></div><div className="metric-grid">{visible.map(item=>{const Icon=item.icon;return <article className="metric-card" key={item.label}><div className="metric-copy"><h3>{item.label}</h3><strong>{item.value}</strong><p><ArrowUpRight size={10}/>{item.change} <span>Compared last month</span></p></div><Icon className="metric-illustration" strokeWidth={2.7}/></article>})}</div>{!visible.length && <p className="empty-state">No metrics match your search.</p>}</section>
    <section className="charts-grid" aria-label="QA performance"><article className="panel"><div className="panel-heading"><ChartPie size={15}/><div><h2>QA Performance Trend</h2><p>Average QA Score</p></div></div><Chart type="line" period={period}/></article><article className="panel"><div className="panel-heading"><ChartPie size={15}/><div><h2>QA Performance Trend</h2><p>Account QA Score</p></div></div><Chart type="bar" period={period}/></article></section>
    <section className="bottom-grid"><article className="panel"><div className="panel-heading"><ChartPie size={15}/><h2>Company Exit Reasons</h2></div><div className="exit-content"><div className="donut" role="img" aria-label="Exit reasons: Career growth 42%, personal reasons 28%, relocation 18%, other 12%"><div><strong>124</strong><span>Total exits</span></div></div><div className="exit-legend">{exits.map(item=><div key={item.name}><i style={{background:item.color}}/><span>{item.name}</span><strong>{item.value}%</strong></div>)}</div></div></article><article className="panel"><div className="panel-heading"><FileChartColumn size={15}/><h2>Onboard &amp; Offboard Trend</h2></div><div className="year-label"><span>‹</span>2026<span>›</span></div><div className="onboard-chart"><svg viewBox="0 0 550 150" role="img" aria-label="Monthly onboarding and offboarding trends">{[25,65,105].map(y=><line key={y} x1="25" x2="535" y1={y} y2={y} className="gridline"/>)}{Array.from({length:12},(_,i)=><g key={i}><rect x={29+i*43} y={130-[65,84,70,99,88,72,106,93,76,90,100,85][i]} width="10" height={[65,84,70,99,88,72,106,93,76,90,100,85][i]} fill="#326b9f"/><rect x={40+i*43} y={130-[23,32,27,40,26,35,31,44,29,20,37,25][i]} width="10" height={[23,32,27,40,26,35,31,44,29,20,37,25][i]} fill="#8fcdd1"/><text x={39+i*43} y="145" textAnchor="middle">{["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][i]}</text></g>)}</svg></div><div className="chart-legend"><span><i style={{background:"#326b9f"}}/>Onboard</span><span><i style={{background:"#8fcdd1"}}/>Offboard</span></div></article></section><ReportSections/><footer>Preview · Sample data <span>Central Admin · View-only access</span></footer>
    </main></div>;
}
