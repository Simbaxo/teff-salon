import { toArray } from "do-not-zip";
import type { Receipt } from "./history";
function xml(s: string) {
  return s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
export function workbook(sales: Receipt[]) {
  const data = [
    [
      "Fecha",
      "Hora",
      "Venta",
      "Cliente",
      "Técnicas",
      "Servicios",
      "Venta neta",
      "Descuento",
      "Propinas",
      "Efectivo",
      "Transferencia",
      "Bold sin recargo",
      "Recargo Bold",
    ],
    ...sales.map((s) => [
      s.day,
      s.time,
      s.id,
      s.customers.map((c) => c.name).join(", "),
      s.techs.map((t) => t.name).join(", "),
      s.items.map((i) => i.itemName).join(", "),
      s.finalTotal,
      s.discountTotal,
      s.tips.reduce((a, t) => a + t.amount, 0),
      ...["CASH", "TRANSFER", "BOLD"].map((m) =>
        s.payments.reduce(
          (a, t) => a + (t.paymentMethod === m ? t.amount : 0),
          0,
        ),
      ),
      s.payments.reduce((a, t) => a + t.processingFee, 0),
    ]),
  ];
  return tableWorkbook(data, "Ventas", "M");
}
export function tableWorkbook(
  data: (string | number)[][],
  title: "Ventas" | "Clientes" | "Rewards",
  end: "M" | "E" | "H",
) {
  const ns = "http://schemas.openxmlformats.org",
    rel = ns + "/officeDocument/2006/relationships",
    sheet = ns + "/spreadsheetml/2006/main";
  const relationships = (type: string, target: string) =>
    `<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`;
  const rows = data
    .map(
      (row) =>
        "<row>" +
        row
          .map((c) =>
            typeof c === "number"
              ? `<c><v>${c}</v></c>`
              : `<c t="inlineStr"><is><t>${xml(c)}</t></is></c>`,
          )
          .join("") +
        "</row>",
    )
    .join("");
  return new Uint8Array(
    toArray([
      {
        path: "[Content_Types].xml",
        data: `<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
      },
      {
        path: "_rels/.rels",
        data: relationships("officeDocument", "xl/workbook.xml"),
      },
      {
        path: "xl/workbook.xml",
        data: `<workbook xmlns="${sheet}" xmlns:r="${rel}"><sheets><sheet name="${title}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      },
      {
        path: "xl/_rels/workbook.xml.rels",
        data: relationships("worksheet", "worksheets/sheet1.xml"),
      },
      {
        path: "xl/worksheets/sheet1.xml",
        data: `<worksheet xmlns="${sheet}"><cols><col min="1" max="13" width="20" customWidth="1"/></cols><sheetData>${rows}</sheetData><autoFilter ref="A1:${end}${data.length}"/></worksheet>`,
      },
    ]),
  );
}
