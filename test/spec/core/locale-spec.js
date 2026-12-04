/*
 * Locale: system locale, options, and user locales.
 */
var Locale = require("mod/core/locale").Locale;

describe("locale-spec", function () {

    var savedUserLocales;

    beforeEach(function () {
        savedUserLocales = Locale.userLocales.slice();
    });

    afterEach(function () {
        Locale.userLocales = savedUserLocales;
    });

    describe("systemLocale", function () {
        it("should have the system's numbering system, not its year format", function () {
            var resolvedOptions = Intl.DateTimeFormat(Locale.systemLocale.identifier).resolvedOptions();
            expect(Locale.systemLocale.numberingSystem).toBe(resolvedOptions.numberingSystem);
        });

        it("should have the system's calendar", function () {
            expect(Locale.systemLocale.calendar).toBeDefined();
        });
    });

    describe("withIdentifier", function () {
        it("should keep the options it's given", function () {
            var locale = Locale.withIdentifier("ar-EG", {numberingSystem: "arab", hourCycle: "h23", numeric: true});
            expect(locale.identifier).toBe("ar-EG");
            expect(locale.numberingSystem).toBe("arab");
            expect(locale.hourCycle).toBe("h23");
            expect(locale.numeric).toBe(true);
        });

        it("should ignore options it doesn't know", function () {
            var locale = Locale.withIdentifier("fr-FR", {identifier: "de-DE"});
            expect(locale.identifier).toBe("fr-FR");
        });
    });

    describe("userLocales", function () {
        it("should default to the system locale", function () {
            Locale.userLocales = null;
            expect(Locale.userLocales.length).toBe(1);
            expect(Locale.userLocales[0]).toBe(Locale.systemLocale);
            expect(Locale.userLocale).toBe(Locale.systemLocale);
        });

        it("should accept Locales and identifiers, and remove duplicates", function () {
            Locale.userLocales = ["fr-CA", Locale.withIdentifier("en-US"), "fr-CA"];
            expect(Locale.userLocales.length).toBe(2);
            expect(Locale.userLocale.identifier).toBe("fr-CA");
            expect(Locale.userLocales[1].identifier).toBe("en-US");
        });

        it("should keep the same array, so range change listeners keep working", function () {
            var locales = Locale.userLocales;
            Locale.userLocales = ["de-DE"];
            expect(Locale.userLocales).toBe(locales);
            expect(locales[0].identifier).toBe("de-DE");
        });

        it("should go back to the system locale when set to null or empty", function () {
            Locale.userLocales = ["de-DE"];
            Locale.userLocales = [];
            expect(Locale.userLocale).toBe(Locale.systemLocale);
        });
    });

    describe("localesForUserIdentity", function () {
        it("should put the identity's locale first, then the system locale", function () {
            var locales = Locale.localesForUserIdentity({locale: "fr-CA"});
            expect(locales[0].identifier).toBe("fr-CA");
            expect(locales[locales.length - 1]).toBe(Locale.systemLocale);
        });

        it("should only have the system locale without an identity locale", function () {
            expect(Locale.localesForUserIdentity({}).length).toBe(1);
            expect(Locale.localesForUserIdentity(null)[0]).toBe(Locale.systemLocale);
        });

        it("should not repeat the system locale", function () {
            var locales = Locale.localesForUserIdentity({locale: Locale.systemLocale.identifier});
            expect(locales.length).toBe(1);
        });
    });
});
