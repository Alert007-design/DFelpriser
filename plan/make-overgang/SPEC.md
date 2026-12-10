# Overgang fra Klaviyo til Make (godkendt af Morten 10/12-2026)

Dansk Folkeparti flytter sine nyhedsbreve fra Klaviyo til Make. Senest onsdag 16/12-2026 skal el-siden sende
til DF's liste i Make i stedet for til Klaviyo. Kontaktperson hos DF: Kristian Krogh Bang (sementa.dk).

## Hvad der sendes
Samme personer som i dag (samme udvælgelse og samtykke). Ved bekræftelse sendes e-mail, fornavn og efternavn
(når de findes), postnummer, kilden "dfpriser.dk/el" og »Pris emne« = EL priser. Ved skift af postnummer sendes
det nye postnummer.

## Sletning
Beder en person om at blive slettet, skal personen også fjernes fra listen i Make. Hvordan det gøres, oplyser
Kristian fredag 11/12-2026. Indtil da logges en sletning som »skal klares manuelt i Make«, og Make må ikke tændes,
før sletningen er bygget.

## Tænd og sluk
Slukket, indtil alle fem værdier er sat i Vercel: MAKE_API_URL, MAKE_BRUGER_ID, MAKE_API_KEY, MAKE_LIST_ID og
MAKE_KILDEFELT. Når de er sat, sendes til Make og ikke længere til Klaviyo. Nøglen står aldrig i koden, i logs
eller i fejlbeskeder. Mailene sendes stadig via Resend.

## Åbne spørgsmål til Kristian
Liste-id, kildefelt, feltnavne, sletning, hvordan »Pris emne« skal sendes, om DF selv flytter de allerede
overførte fra Klaviyo, hvilken virksomhed Make er, og om data bliver i EU (til privatlivspolitikken).
