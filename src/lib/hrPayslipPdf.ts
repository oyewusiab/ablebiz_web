import jsPDF from "jspdf";
import { formatNgn, type HrPayslip } from "./hrFinanceEngine";

/**
 * Generates and downloads a branded, print-ready A4 PDF payslip for an employee.
 * Uses only the verified persisted HrPayslip record (never alters calculations).
 */
export function downloadPayslipPdf(payslip: HrPayslip, companyName = "ABLEBIZ Business Services Limited") {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 16;

  // Brand Header Banner
  doc.setFillColor(10, 37, 88); // #0A2558
  doc.roundedRect(margin, y, contentWidth, 26, 3, 3, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(companyName, margin + 6, y + 10);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(226, 232, 240);
  doc.text("CONFIDENTIAL EMPLOYEE PAYSLIP", margin + 6, y + 17);
  doc.text(`Period: ${payslip.period_label}   |   Payslip No: ${payslip.payslip_number}`, margin + 6, y + 22);

  // Payment Status Badge (Top Right)
  const isPaid = payslip.payment_status === "paid";
  doc.setFillColor(isPaid ? 16 : 217, isPaid ? 185 : 119, isPaid ? 129 : 6);
  doc.roundedRect(pageWidth - margin - 46, y + 7, 40, 10, 2, 2, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text(isPaid ? "STATUS: PAID" : "APPROVED / UNPAID", pageWidth - margin - 26, y + 13.5, { align: "center" });

  y += 33;

  // Employee & Payment Metadata Box
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, contentWidth, 30, 2, 2, "FD");
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9);

  const leftCol = margin + 5;
  const rightCol = margin + contentWidth / 2 + 4;

  doc.setFont("helvetica", "bold");
  doc.text("Employee Name:", leftCol, y + 7);
  doc.setFont("helvetica", "normal");
  doc.text(payslip.employee_name || "—", leftCol + 32, y + 7);

  doc.setFont("helvetica", "bold");
  doc.text("Email:", leftCol, y + 14);
  doc.setFont("helvetica", "normal");
  doc.text(payslip.employee_email || "—", leftCol + 32, y + 14);

  doc.setFont("helvetica", "bold");
  doc.text("Department:", leftCol, y + 21);
  doc.setFont("helvetica", "normal");
  doc.text(payslip.department || "Operations", leftCol + 32, y + 21);

  doc.setFont("helvetica", "bold");
  doc.text("Job Title:", leftCol, y + 27);
  doc.setFont("helvetica", "normal");
  doc.text(payslip.job_title || "Staff Member", leftCol + 32, y + 27);

  doc.setFont("helvetica", "bold");
  doc.text("Issued At:", rightCol, y + 7);
  doc.setFont("helvetica", "normal");
  doc.text(payslip.issued_at ? new Date(payslip.issued_at).toLocaleDateString() : "—", rightCol + 32, y + 7);

  doc.setFont("helvetica", "bold");
  doc.text("Payment Status:", rightCol, y + 14);
  doc.setFont("helvetica", "normal");
  doc.text(isPaid ? "Paid & Confirmed" : "Approved (Pending Payment)", rightCol + 32, y + 14);

  doc.setFont("helvetica", "bold");
  doc.text("Payment Ref:", rightCol, y + 21);
  doc.setFont("helvetica", "normal");
  doc.text(payslip.payment_reference || "Pending", rightCol + 32, y + 21);

  doc.setFont("helvetica", "bold");
  doc.text("Paid Date:", rightCol, y + 27);
  doc.setFont("helvetica", "normal");
  doc.text(payslip.paid_at ? new Date(payslip.paid_at).toLocaleDateString() : "Pending", rightCol + 32, y + 27);

  y += 38;

  // Earnings & Allowances Section
  doc.setFillColor(10, 37, 88);
  doc.rect(margin, y, contentWidth, 8, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text("EARNINGS & ALLOWANCES", leftCol, y + 5.5);
  doc.text(`AMOUNT (${payslip.currency || "NGN"})`, pageWidth - margin - 5, y + 5.5, { align: "right" });
  y += 10;

  const earningsRows: Array<{ label: string; amount: number }> = [
    { label: "Basic Salary", amount: Number(payslip.basic_salary || 0) },
  ];
  const allowances = Array.isArray(payslip.allowances_breakdown) ? payslip.allowances_breakdown : [];
  for (const a of allowances) {
    if (Number(a.amount || 0) > 0) {
      earningsRows.push({ label: a.name || "Allowance", amount: Number(a.amount || 0) });
    }
  }
  if (Number(payslip.bonuses_total || 0) > 0) {
    earningsRows.push({ label: "Bonuses / Commissions / Benefits", amount: Number(payslip.bonuses_total || 0) });
  }

  doc.setTextColor(30, 41, 59);
  doc.setFontSize(9);
  for (const row of earningsRows) {
    doc.setFont("helvetica", "normal");
    doc.text(row.label, leftCol, y + 4);
    doc.text(formatNgn(row.amount, payslip.currency), pageWidth - margin - 5, y + 4, { align: "right" });
    doc.setDrawColor(241, 245, 249);
    doc.line(margin, y + 6.5, pageWidth - margin, y + 6.5);
    y += 7.5;
  }

  // Gross Earnings Total Bar
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, contentWidth, 8, "F");
  doc.setFont("helvetica", "bold");
  doc.setTextColor(10, 37, 88);
  doc.text("GROSS EARNINGS", leftCol, y + 5.5);
  doc.text(formatNgn(payslip.gross_pay, payslip.currency), pageWidth - margin - 5, y + 5.5, { align: "right" });
  y += 14;

  // Deductions Section
  doc.setFillColor(180, 83, 9); // Amber/Rust header
  doc.rect(margin, y, contentWidth, 8, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text("DEDUCTIONS (STATUTORY, VOLUNTARY & LOAN REPAYMENTS)", leftCol, y + 5.5);
  doc.text(`AMOUNT (${payslip.currency || "NGN"})`, pageWidth - margin - 5, y + 5.5, { align: "right" });
  y += 10;

  const deductions = Array.isArray(payslip.deductions_breakdown) ? payslip.deductions_breakdown : [];
  doc.setTextColor(30, 41, 59);
  doc.setFontSize(9);

  if (deductions.length === 0) {
    doc.setFont("helvetica", "italic");
    doc.setTextColor(100, 116, 139);
    doc.text("No deductions applied for this pay period.", leftCol, y + 4);
    y += 8;
  } else {
    for (const d of deductions) {
      doc.setFont("helvetica", "normal");
      doc.text(`${d.name} [${String(d.type || "deduction").replace(/_/g, " ")}]`, leftCol, y + 4);
      doc.text(formatNgn(d.amount, payslip.currency), pageWidth - margin - 5, y + 4, { align: "right" });
      doc.setDrawColor(241, 245, 249);
      doc.line(margin, y + 6.5, pageWidth - margin, y + 6.5);
      y += 7.5;
    }
  }

  // Total Deductions Bar
  doc.setFillColor(254, 243, 199);
  doc.rect(margin, y, contentWidth, 8, "F");
  doc.setFont("helvetica", "bold");
  doc.setTextColor(146, 64, 14);
  doc.text("TOTAL DEDUCTIONS", leftCol, y + 5.5);
  doc.text(formatNgn(payslip.deductions_total, payslip.currency), pageWidth - margin - 5, y + 5.5, { align: "right" });
  y += 15;

  // Net Pay Highlight Box
  doc.setFillColor(16, 185, 129);
  doc.roundedRect(margin, y, contentWidth, 14, 2.5, 2.5, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("NET PAY", leftCol, y + 9);
  doc.text(formatNgn(payslip.net_pay, payslip.currency), pageWidth - margin - 5, y + 9, { align: "right" });
  y += 24;

  // Confidentiality Footer
  doc.setTextColor(100, 116, 139);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text(
    "This payslip was generated from the ABLEBIZ Suite HR Financial Management System. Please treat this document as strictly confidential.",
    margin,
    y
  );
  doc.text(`Generated on ${new Date().toLocaleString()}`, margin, y + 5);

  const safeFileName = `ABLEBIZ_Payslip_${payslip.period_label}_${payslip.payslip_number}.pdf`.replace(/[^a-zA-Z0-9._-]/g, "_");
  doc.save(safeFileName);
}
