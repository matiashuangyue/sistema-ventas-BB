import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import {
  formatearDiaCobros as formatearDia,
  formatearGeneracionCobros as formatearGeneracion,
  formatearMonedaCobro as formatearMoneda,
} from "../cobranzas/imprimirCobrosDiarios.js";

const EMPRESA = "B&B Distribuidora";
const MARGEN = 14;
const ROLES = { admin: "Administrador", vendedor: "Vendedor" };

export function describirPeriodo(desde, hasta) {
  if (desde && hasta) {
    if (desde === hasta) return formatearDia(desde);
    return `Del ${formatearDia(desde)} al ${formatearDia(hasta)}`;
  }
  if (desde) return `Desde el ${formatearDia(desde)}`;
  if (hasta) return `Hasta el ${formatearDia(hasta)}`;
  return "Todo el historial";
}

export function crearReporteVentasPDF({ data, desde, hasta, autor }) {
  const { resumen, porAutor } = data;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const ancho = doc.internal.pageSize.getWidth();
  const alto = doc.internal.pageSize.getHeight();
  const periodo = describirPeriodo(desde, hasta);
  const generado = formatearGeneracion();
  const titulo = "Reporte de ventas";
  doc.setProperties({ title: titulo, author: EMPRESA, subject: periodo });

  doc.setFontSize(10);
  const seleccion = doc.splitTextToSize(autor || "Todas las ventas", ancho - MARGEN * 2);
  const inicioTabla = 40 + seleccion.length * 4.5;
  const margin = { top: inicioTabla, right: MARGEN, bottom: 18, left: MARGEN };
  autoTable(doc, {
    startY: inicioTabla,
    margin,
    theme: "plain",
    head: [["Total vendido", "Ventas realizadas", "Ticket promedio"]],
    body: [[
      formatearMoneda(resumen.total),
      String(resumen.cantidad),
      formatearMoneda(resumen.promedio),
    ]],
    styles: { fillColor: [239, 246, 255], cellWidth: (ancho - MARGEN * 2) / 3 },
    headStyles: {
      textColor: [51, 65, 85], fontSize: 9, fontStyle: "normal",
      cellPadding: { top: 3, right: 3, bottom: 0, left: 3 },
    },
    bodyStyles: {
      textColor: [30, 64, 128], fontSize: 13, fontStyle: "bold",
      cellPadding: { top: 1, right: 3, bottom: 3, left: 3 },
    },
  });

  const filas = porAutor.map(({ usuario, cantidad, total, promedio }) => [
    usuario ? `${usuario.nombre}\n@${usuario.username}` : "Sin autor registrado",
    usuario ? ROLES[usuario.rol] || usuario.rol : "-",
    String(cantidad),
    formatearMoneda(total),
    formatearMoneda(promedio),
  ]);
  if (filas.length === 0) {
    filas.push([{ content: "Sin ventas para los filtros seleccionados.", colSpan: 5 }]);
  }

  autoTable(doc, {
    startY: doc.lastAutoTable.finalY + 8,
    margin,
    theme: "striped",
    head: [["Nombre y usuario", "Rol", "Ventas", "Total vendido", "Ticket promedio"]],
    body: filas,
    rowPageBreak: "avoid",
    showHead: "everyPage",
    styles: { fontSize: 9, cellPadding: 2.5, textColor: [30, 41, 59], valign: "middle" },
    headStyles: { fillColor: [30, 64, 128], textColor: 255 },
    alternateRowStyles: { fillColor: [241, 245, 249] },
    columnStyles: {
      0: { cellWidth: ancho - MARGEN * 2 - 128 },
      1: { cellWidth: 30 },
      2: { cellWidth: 18 },
      3: { cellWidth: 40 },
      4: { cellWidth: 40 },
    },
    didParseCell: ({ column, cell }) => {
      if (column.index >= 2) cell.styles.halign = "right";
    },
  });

  const paginas = doc.getNumberOfPages();
  for (let pagina = 1; pagina <= paginas; pagina += 1) {
    doc.setPage(pagina);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(30, 64, 128);
    doc.text(EMPRESA, MARGEN, 15);
    doc.setFontSize(19);
    doc.setTextColor(15, 23, 42);
    doc.text(titulo, MARGEN, 25);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text(periodo, MARGEN, 32);
    doc.text(seleccion, MARGEN, 37);
    doc.setDrawColor(203, 213, 225);
    doc.line(MARGEN, alto - 13, ancho - MARGEN, alto - 13);
    doc.setFontSize(8);
    doc.text(`Generado el ${generado} (hora argentina)`, MARGEN, alto - 8);
    doc.text(`Página ${pagina} de ${paginas}`, ancho - MARGEN, alto - 8, { align: "right" });
  }
  return doc;
}

export async function descargarReporteVentasPDF({ data, desde, hasta, autor }) {
  const doc = crearReporteVentasPDF({ data, desde, hasta, autor });
  const periodo = [desde, hasta].filter(Boolean).join("_") || "total";
  await doc.save(`reporte-ventas-${periodo}.pdf`, { returnPromise: true });
}
