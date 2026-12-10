"use client";

import { useState } from "react";
import { Activity, ChartNoAxesCombined } from "lucide-react";

const traffic = [
  { name: "Okay", color: "#69c8b4", values: [12, 21, 44, 81, 31, 44] },
  { name: "Shaky", color: "#9186ef", values: [63, 49, 59, 84, 98, 76] },
  { name: "Exit Statuses", color: "#ff9f9f", values: [71, 99, 9, 35, 34, 79] },
];
const attendance = [
  { label: "Present", value: 86, color: "#2860ed" },
  { label: "Late", value: 16, color: "#f3a000" },
  { label: "Undertime", value: 12, color: "#8e54ed" },
  { label: "Absent", value: 4, color: "#fa444d" },
  { label: "Vacation leave", value: 4, color: "#13b6a6" },
  { label: "Sick leave", value: 4, color: "#08b1c6" },
  { label: "Rest day", value: 54, color: "#96a5bb" },
];
const daily = [
  ["2026-11-08",0,0,0,0,0,0,6,0,0],
  ["2026-11-09",5,0,0,0,1,0,0,40,40],
  ["2026-11-10",6,0,0,0,0,0,0,48,48],
  ["2026-11-11",3,2,1,0,0,0,0,48,30],
  ["2026-11-12",3,1,1,0,0,1,0,40,38.3],
  ["2026-11-13",4,1,0,0,1,0,0,40,39.8],
  ["2026-11-14",0,0,0,0,0,0,6,0,0],
  ["2026-11-15",0,0,0,0,0,0,6,0,0],
  ["2026-11-16",3,1,1,0,0,1,0,40,38.3],
];

function TrafficCharts() {
  const weeks = ["Sep 25","Oct 2","Oct 9","Oct 16","Oct 23","Oct 30","Nov 6","Nov 13","Nov 20","Nov 27","Dec 4","Dec 11"];
  return <section className="report-grid" aria-label="Traffic light reports">
    <article className="panel traffic-panel"><div className="report-heading"><Activity size={16}/><div><h2>Weekly Traffic Lights trends</h2><p>Saved status counts across all accounts. Exit captures Account Removed, Terminated, and Resigned.</p></div><span className="week-ending">Week ending Dec 11</span></div><svg viewBox="0 0 540 265" className="report-chart" role="img" aria-label="Weekly status counts: one Okay on December 4, all other counts zero">{[0,1,2,3,4].map(v=><g key={v}><line x1="30" x2="522" y1={230-v*50} y2={230-v*50} className="gridline"/><text x="23" y={233-v*50} textAnchor="end">{v}</text></g>)}{weeks.map((w,i)=><g key={w}><line x1={30+i*44.7} x2={30+i*44.7} y1="30" y2="230" className="gridline"/><text x={30+i*44.7} y="244" textAnchor="middle">{w}</text><circle cx={30+i*44.7} cy="230" r="2" fill="white" stroke="#ff7777"/></g>)}<path d="M30 230 H432 C446 230 459 180 477 180 S508 230 522 230" stroke="#16aa58" strokeWidth="2" fill="none"/><circle cx="477" cy="180" r="2.5" fill="white" stroke="#16aa58"/><path d="M30 230 H522" stroke="#ff7777" fill="none"/></svg><div className="chart-legend"><span><i style={{background:"#ff7777"}}/>Exit statuses</span><span><i style={{background:"#16aa58"}}/>Okay</span><span><i style={{background:"#ed9b54"}}/>Shaky</span></div></article>
    <article className="panel traffic-panel"><div className="report-heading"><ChartNoAxesCombined size={16}/><h2>Traffic Light per account</h2></div><svg className="report-chart account-chart" viewBox="0 0 540 265" role="img" aria-label="Okay, Shaky, and Exit status counts by account">{[0,20,40,60,80,100].map(v=><g key={v}><line x1="35" x2="525" y1={230-v*1.95} y2={230-v*1.95} className="gridline"/><text x="28" y={233-v*1.95} textAnchor="end">{v}</text></g>)}{["RM","DFT","FLEX","JIS","BF","FLEET"].map((label,i)=><g key={label}><text x={61+i*86} y="247" textAnchor="middle">{label}</text>{traffic.map((s,j)=><rect key={s.name} x={38+i*86+j*15} y={230-s.values[i]*1.95} width="14" height={s.values[i]*1.95} fill={s.color}/>)}</g>)}</svg><div className="chart-legend">{traffic.map(s=><span key={s.name}><i style={{background:s.color}}/>{s.name}</span>)}</div></article>
  </section>;
}

function TrainingTrends() {
  const [view,setView] = useState("Quarterly");
  const rows = view === "Quarterly" ? [["Q1",76,16,"21.1%","83.2%"],["Q2",69,8,"12.5%","87.5%"],["Q3",42,5,"13.7%","90.9%"],["Unspecified",5,0,"0.0%","100.0%"]] : [["Sep",25,4,"16.0%","84.0%"],["Oct",34,3,"8.8%","91.2%"],["Nov",29,4,"13.8%","86.2%"],["Dec",18,1,"5.6%","94.4%"]];
  const points = view === "Quarterly" ? "30,38 190,84 350,83 510,144" : "30,58 190,106 350,76 510,125";
  return <article className="panel training-panel"><div className="training-heading"><div><h2>Combined Training Trends</h2><p>COMBINED TRAINEE TRENDS · {view.toUpperCase()} TRAJECTORY (ATTRITION %)</p></div><div className="trajectory-tabs">{["Quarterly","Monthly"].map(v=><button key={v} className={view===v ? "selected" : ""} aria-pressed={view===v} onClick={()=>setView(v)}>{v} Trajectory</button>)}</div></div><svg className="training-chart" viewBox="0 0 540 180" role="img" aria-label={`${view} training attrition rates`}><defs><linearGradient id="trainingFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d5a94a" stopOpacity=".23"/><stop offset="1" stopColor="#d5a94a" stopOpacity="0"/></linearGradient></defs>{[0,6,12,18,24].map((v,i)=><g key={v}><line x1="30" x2="510" y1={145-i*29} y2={145-i*29} className="training-gridline"/><text x="23" y={148-i*29} textAnchor="end">{v}%</text></g>)}<polygon points={`30,145 ${points} 510,145`} fill="url(#trainingFill)"/><polyline points={points} fill="none" stroke="#d5a52f" strokeWidth="1.8"/>{points.split(" ").map((p,i)=>{const [x,y]=p.split(",");return <g key={i}><circle cx={x} cy={y} r="2" fill="white" stroke="#d5a52f"/><text x={x} y="164" textAnchor="middle">{rows[i][0]}</text></g>})}</svg><details className="training-details" open><summary>Data table breakdown</summary><div className="table-overflow"><table className="training-table"><thead><tr>{[`${view} period`,"Roster count","Losses","Attrition rate","Attendance rate"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map(row=><tr key={row[0]}>{row.map((cell,i)=><td key={i} className={i===2 ? "loss-value" : i===4 ? "attendance-value" : ""}>{i===3 ? <span className="rate-badge">{cell}</span> : cell}</td>)}</tr>)}</tbody></table></div></details></article>;
}

export default function ReportSections() {
  const stops=attendance.map((item,index)=>{const start=attendance.slice(0,index).reduce((total,entry)=>total+entry.value,0)/180*100;return `${item.color} ${start}% ${start+item.value/180*100}%`;}).join(",");
  return <><TrafficCharts/><section className="report-grid detail-grid" aria-label="Training and attendance reports"><TrainingTrends/><article className="panel attendance-panel"><h2>Attendance breakdown</h2><p>Employee-days by calendar attendance status</p><div className="attendance-content"><div className="attendance-donut" style={{background:`conic-gradient(${stops})`}} role="img" aria-label="180 employee-days by attendance status"><div><strong>180</strong><span>employee-days</span></div></div><div className="attendance-legend">{attendance.map(item=><div key={item.label}><i style={{background:item.color}}/><span>{item.label}</span><strong>{item.value}</strong></div>)}</div></div></article></section><section className="panel daily-panel"><details open><summary>View daily totals</summary><div className="table-overflow daily-table-scroll"><table className="daily-table"><thead><tr>{["Date","Present","Late","Undertime","Absent","Vacation leave","Sick leave","Rest day","Scheduled hours","Rendered hours"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{daily.map(row=><tr key={row[0]}>{row.map((cell,i)=><td key={i}>{cell}</td>)}</tr>)}</tbody></table></div></details></section></>;
}
