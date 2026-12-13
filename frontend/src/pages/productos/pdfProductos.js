import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";

const EMPRESA = "B&B Distribuidora";
const MARGEN = 14;
const MARGEN_INFERIOR = 18;
const FORMATO_FECHA = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const FORMATO_PRECIO = new Intl.NumberFormat("es-AR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function obtenerEscalasPdf(variante, listaPrecio) {
  const escalas = (variante.precios ?? [])
    .filter((escala) => (
      escala.cantidadMinima > 0 &&
      escala.precio != null &&
      (!listaPrecio || escala.listaPrecioId === listaPrecio.id)
    ))
    .sort((a, b) => a.cantidadMinima - b.cantidadMinima || a.precio - b.precio);

  if (listaPrecio) return escalas;

  const escalasUnicas = new Map(escalas.map((escala) => [
    `${escala.cantidadMinima}:${escala.precio}`,
    escala,
  ]));
  return [...escalasUnicas.values()];
}

export function crearPdfProductos(variantes, { listaPrecio, conPrecios, fecha = new Date() } = {}) {
  const mostrarPrecios = Boolean(listaPrecio || conPrecios);
  const titulo = listaPrecio ? "Lista de precios" : conPrecios ? "Catálogo con precios" : "Catálogo de productos";
  const fechaTexto = FORMATO_FECHA.format(fecha);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const ancho = doc.internal.pageSize.getWidth();
  const alto = doc.internal.pageSize.getHeight();
  const variantesOrdenadas = [...variantes].sort((a, b) => (
    a.producto.nombre.localeCompare(b.producto.nombre, "es-AR") ||
    a.nombre.localeCompare(b.nombre, "es-AR", { numeric: true })
  ));
  const grupos = new Map();

  for (const variante of variantesOrdenadas) {
    const { producto } = variante;
    const clave = producto.id ?? producto.nombre;

    if (!grupos.has(clave)) grupos.set(clave, { producto, variantes: [] });
    grupos.get(clave).variantes.push(variante);
  }

  doc.setProperties({ title: titulo, author: EMPRESA });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  const nombreLista = listaPrecio
    ? doc.splitTextToSize(listaPrecio.nombre.normalize(), ancho - MARGEN * 2)
    : [];
  const inicioTabla = 33 + nombreLista.length * 4.5;
  const anchoTabla = ancho - MARGEN * 2;
  let inicioGrupo = inicioTabla;

  for (const { producto, variantes: variantesProducto } of grupos.values()) {
    const encabezado = [producto.nombre, producto.categoria].filter(Boolean).join(" · ").normalize();
    const cabecera = [[{
      content: encabezado,
      colSpan: mostrarPrecios ? 3 : 1,
      styles: { fontSize: 11 },
    }]];

    if (mostrarPrecios) cabecera.push(["Variante", "Pedido mínimo", "Precio unitario (ARS)"]);

    autoTable(doc, {
      startY: inicioGrupo,
      margin: { top: inicioTabla, right: MARGEN, bottom: MARGEN_INFERIOR, left: MARGEN },
      theme: "striped",
      showHead: "everyPage",
      rowPageBreak: "avoid",
      head: cabecera,
      body: variantesProducto.map((variante) => {
        const nombre = variante.nombre.normalize();
        if (!mostrarPrecios) return [nombre];

        const escalas = obtenerEscalasPdf(variante, listaPrecio);
        if (!escalas.length) return [nombre, "-", "Consultar"];

        return [
          nombre,
          escalas.map(({ cantidadMinima }) => `${cantidadMinima} u.`).join("\n"),
          escalas.map(({ precio }) => `$ ${FORMATO_PRECIO.format(precio)}`).join("\n"),
        ];
      }),
      styles: {
        font: "helvetica",
        fontSize: 9.5,
        cellPadding: { top: 2.3, right: 4, bottom: 2.3, left: 4 },
        valign: "top",
        textColor: [30, 41, 59],
      },
      headStyles: { fillColor: [30, 64, 128], textColor: 255 },
      alternateRowStyles: { fillColor: [241, 245, 249] },
      columnStyles: mostrarPrecios
        ? {
            0: { cellWidth: anchoTabla - 75 },
            1: { cellWidth: 32, halign: "right" },
            2: { cellWidth: 43, halign: "right" },
          }
        : { 0: { cellWidth: anchoTabla } },
      didParseCell: ({ section, row, column, cell }) => {
        if (section !== "head" || row.index !== 1) return;

        cell.styles.fillColor = [226, 232, 240];
        cell.styles.textColor = [30, 41, 59];
        if (column.index > 0) cell.styles.halign = "right";
      },
      willDrawPage: ({ cursor, table, pageNumber }) => {
        if (pageNumber !== 1 || cursor.y <= inicioTabla) return;

        const alturaInicial = table.getHeadHeight(table.columns) + table.body[0].height;
        if (cursor.y + alturaInicial > alto - MARGEN_INFERIOR) {
          doc.addPage();
          cursor.y = inicioTabla;
        }
      },
    });

    inicioGrupo = doc.lastAutoTable.finalY + 5;
  }

  const paginas = doc.getNumberOfPages();
  for (let pagina = 1; pagina <= paginas; pagina += 1) {
    doc.setPage(pagina);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(30, 64, 128);
    doc.text(EMPRESA, MARGEN, 15);
    doc.setFontSize(20);
    doc.setTextColor(15, 23, 42);
    doc.text(titulo, MARGEN, 26);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text(fechaTexto, ancho - MARGEN, 15, { align: "right" });
    if (nombreLista.length) doc.text(nombreLista, MARGEN, 33);

    doc.setDrawColor(203, 213, 225);
    doc.line(MARGEN, alto - 13, ancho - MARGEN, alto - 13);
    doc.setFontSize(8);
    doc.text(`Página ${pagina} de ${paginas}`, ancho - MARGEN, alto - 8, { align: "right" });
  }

  return doc;
}

export async function descargarPdfProductos(variantes, { listaPrecio, conPrecios } = {}) {
  const fecha = new Date();
  const fechaArchivo = FORMATO_FECHA.format(fecha).replaceAll("/", "-");
  const nombre = listaPrecio ? "lista-de-precios" : conPrecios ? "catalogo-con-precios" : "catalogo-de-productos";
  const doc = crearPdfProductos(variantes, { listaPrecio, conPrecios, fecha });
  await doc.save(`${nombre}-${fechaArchivo}.pdf`, { returnPromise: true });
}
