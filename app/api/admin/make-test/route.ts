import { feltVaerdi, makeHttp, makeKlient, makeKonfig, MAKE_TESTLISTE } from "@/lib/make";

export const maxDuration = 60;

/** Kun Mortens egne adresser kan bruges i testen. */
const TILLADTE = new Set(["dfmome1980@gmail.com", "dfmome@ft.dk"]);

/**
 * Prøvekørsel mod Kristians testliste i Make. Virker kun i Preview og kun når MAKE_LIST_ID er testlisten, så den aldrig
 * kan ramme DF's rigtige lister. Rører ikke databasen.
 *
 * GET ?email=<Mortens adresse>         tilmelder (som en ny elpris-tilmelding), skifter postnummer og slår op
 * GET ?email=<Mortens adresse>&fjern=1 kører derudover sletningen: EL priser fjernes, og står der intet andet,
 *                                      tages adressen af testlisten
 */
export async function GET(req: Request) {
  const k = makeKonfig();
  if (process.env.VERCEL_ENV !== "preview" || !k || k.liste !== MAKE_TESTLISTE) {
    return new Response("Ikke tilladt", { status: 404 });
  }
  const url = new URL(req.url);
  const email = (url.searchParams.get("email") ?? "").trim().toLowerCase();
  if (!TILLADTE.has(email)) return new Response("Ikke tilladt", { status: 403 });

  const http = makeHttp(k);
  const klient = makeKlient()!;
  const trin: Record<string, unknown>[] = [];
  const kor = async (navn: string, fn: () => Promise<unknown>) => {
    try {
      const svar = await fn();
      trin.push({ trin: navn, ok: true, ...(svar === undefined ? {} : { svar }) });
      return true;
    } catch (e) {
      trin.push({ trin: navn, ok: false, fejl: e instanceof Error ? e.message : String(e) });
      return false;
    }
  };
  const opslag = async () => {
    const p = await http.find(email);
    return p === null ? "findes ikke (404)" : { person: p, prisEmne: feltVaerdi(p, "EXTRA7"), kilde: feltVaerdi(p, "EXTRA6") };
  };

  const ok =
    (await kor("opslag før", opslag)) &&
    (await kor("tilmeld", async () => {
      const profil = await klient.hentProfil(email);
      const prisEmne = profil?.prisEmne ?? [];
      if (!prisEmne.includes("EL priser")) prisEmne.push("EL priser");
      await klient.importer({ email, postnummer: "1240", prisEmne, navn: { fornavn: "Test", efternavn: "Messerschmidt" } });
      await klient.abonner(email);
    })) &&
    (await kor("opslag efter tilmelding", opslag)) &&
    (await kor("skift postnummer", () => klient.importer({ email, postnummer: "2920" }))) &&
    (await kor("opslag efter skift", opslag));

  if (ok && url.searchParams.get("fjern") === "1") {
    await kor("slet", async () => {
      const profil = await klient.hentProfil(email);
      if (!profil) return "findes ikke";
      const rest = profil.prisEmne.filter((v) => v !== "EL priser");
      if (rest.length > 0) {
        await klient.saetPrisEmne(profil.id, rest);
        return { blevPaaListen: true, prisEmne: rest };
      }
      await klient.fjernFraListe(profil.id);
      return { fjernetFraListen: true };
    });
    await kor("opslag efter sletning", opslag);
  }

  return Response.json({ liste: k.liste, trin });
}
