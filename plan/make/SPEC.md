# Make i stedet for Klaviyo (godkendt af Morten 12/12-2026)

Elpris-tjenesten (dfpriser.dk/el) skal sende til DF's Make i stedet for Klaviyo. Aftalt med Kristian Krogh Bang.

- Make bruges, når MAKE_API_USER, MAKE_API_KEY og MAKE_LIST_ID alle er sat. Ellers Klaviyo som i dag.
- Indtil 16/12: MAKE_LIST_ID=13739 (testliste) kun i Preview. Produktion kører på Klaviyo uændret.
- Ny tilmelding: personen slås op (by_email); navn, zip og Pris emne (EXTRA7, EL priser lagt til eksisterende) sendes
  uden status; derefter tilmelding med status=active og EXTRA6 = "dfpriser.dk/el". tag=merge altid.
- Skift af postnummer: kun zip, uden status, og kun hvis personen findes.
- Sletning: EL priser fjernes fra Pris emne. Står der intet andet, fjernes personen fra listen (bulkremove).
  Make kan ikke tømme enkelte felter, så postnummer og navn bliver stående hos DF.
- Testrute /el/api/admin/make-test: kun Preview, kun testlisten, kun Mortens egne adresser.
- 16/12: MAKE_LIST_ID=18968 i produktion (samme liste som benzin).
