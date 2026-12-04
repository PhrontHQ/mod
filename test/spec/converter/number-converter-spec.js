/*
 * NumberConverter: decimals, locales, and strict parsing.
 *
 * Expected strings are built with Intl.NumberFormat in the test rather than
 * typed out, so the specs don't depend on the engine's CLDR version (e.g.
 * French uses a narrow no-break space as group separator in recent versions,
 * a no-break space in older ones). A few separators that are stable across
 * CLDR versions are also checked literally, so the converter can't pass by
 * calling Intl wrongly in the same way as the test.
 */
var NumberConverter = require("mod/core/converter/number-converter").NumberConverter,
    NumberValidator = require("mod/core/converter/number-converter").NumberValidator,
    parseLocalizedNumber = require("mod/core/converter/number-converter").parseLocalizedNumber,
    parseCompactNumber = require("mod/core/converter/number-converter").parseCompactNumber,
    Locale = require("mod/core/locale").Locale;

describe("number-converter-spec", function () {

    var LOCALES = ["en-US", "de-DE", "fr-FR", "de-CH", "hi-IN", "ar-EG", "ja-JP"],
        numberConverter, savedUserLocales;

    function intl(locale, value, options) {
        return new Intl.NumberFormat(locale, options).format(value);
    }

    beforeEach(function () {
        numberConverter = new NumberConverter();
        numberConverter.locale = "en-US";
        savedUserLocales = Locale.userLocales.slice();
    });

    afterEach(function () {
        Locale.userLocales = savedUserLocales;
    });

    describe("decimals", function () {
        it("should show whole numbers with decimals: 0", function () {
            numberConverter.decimals = 0;
            expect(numberConverter.convert(2.6)).toBe("3");
            expect(numberConverter.convert(1234.4)).toBe("1,234");
        });

        it("should show up to 2 decimals when decimals isn't set", function () {
            expect(numberConverter.decimals).toBe(2);
            expect(numberConverter.convert(1.23456)).toBe("1.23");
            expect(numberConverter.convert(12.2)).toBe("12.2");
        });

        it("should pad with zeros when forceDecimals is set", function () {
            numberConverter.decimals = 2;
            numberConverter.forceDecimals = true;
            expect(numberConverter.convert(12.2)).toBe("12.20");
            numberConverter.locale = "de-DE";
            expect(numberConverter.convert(12.2)).toBe("12,20");
        });

        it("should tell whether decimals was set", function () {
            expect(numberConverter.hasSpecifiedDecimals).toBe(false);
            numberConverter.decimals = 0;
            expect(numberConverter.hasSpecifiedDecimals).toBe(true);
        });

        it("should still shorten with the shorten option", function () {
            numberConverter.shorten = true;
            numberConverter.decimals = 0;
            expect(numberConverter.convert(1509000)).toBe("2M");
        });
    });

    describe("locales", function () {
        it("should use the locale's separators", function () {
            LOCALES.forEach(function (locale) {
                numberConverter.locale = locale;
                expect(numberConverter.convert(1234567.891)).toBe(intl(locale, 1234567.891, {maximumFractionDigits: 2}));
            });
        });

        it("should use , as German decimal separator and . as group separator", function () {
            numberConverter.locale = "de-DE";
            expect(numberConverter.convert(1234567.891)).toBe("1.234.567,89");
        });

        it("should use , as French decimal separator and a space as group separator", function () {
            numberConverter.locale = "fr-FR";
            var result = numberConverter.convert(1234567.891);
            expect(result.slice(-3)).toBe(",89");
            expect(/^1\s234\s567,89$/.test(result)).toBe(true);
        });

        it("should accept a Locale as well as an identifier", function () {
            numberConverter.locale = Locale.withIdentifier("de-DE");
            expect(numberConverter.convert(1.5)).toBe("1,5");
        });

        it("should default to the user's locale, read at each conversion", function () {
            var defaultConverter = new NumberConverter();
            Locale.userLocales = ["de-DE"];
            expect(defaultConverter.convert(1234.5)).toBe(intl("de-DE", 1234.5, {maximumFractionDigits: 2}));
            Locale.userLocales = ["fr-FR"];
            expect(defaultConverter.convert(1234.5)).toBe(intl("fr-FR", 1234.5, {maximumFractionDigits: 2}));
        });

        it("should prefer its own locale to the user's", function () {
            Locale.userLocales = ["de-DE"];
            expect(numberConverter.convert(1.5)).toBe("1.5");
        });
    });

    describe("revert", function () {
        it("should read the locale's decimal separator", function () {
            numberConverter.locale = "de-DE";
            expect(numberConverter.revert("1,5")).toBe(1.5);
            expect(numberConverter.revert("1.234,5")).toBe(1234.5);
            numberConverter.locale = "fr-FR";
            expect(numberConverter.revert("1,5")).toBe(1.5);
        });

        it("should accept any space as French group separator", function () {
            numberConverter.locale = "fr-FR";
            expect(numberConverter.revert("1 234,5")).toBe(1234.5);
            expect(numberConverter.revert("1\u00a0234,5")).toBe(1234.5);
            expect(numberConverter.revert("1\u202f234,5")).toBe(1234.5);
        });

        it("should accept both apostrophes as Swiss group separator", function () {
            numberConverter.locale = "de-CH";
            expect(numberConverter.revert("1'234.5")).toBe(1234.5);
            expect(numberConverter.revert("1\u2019234.5")).toBe(1234.5);
        });

        it("should read the locale's digits", function () {
            numberConverter.locale = "ar-EG";
            expect(numberConverter.revert(intl("ar-EG", 1234.5))).toBe(1234.5);
        });

        it("should refuse text that isn't a number", function () {
            expect(function () { numberConverter.revert("12abc"); }).toThrow();
            expect(function () { numberConverter.revert("abc"); }).toThrow();
            expect(function () { numberConverter.revert(""); }).toThrow();
            expect(function () { numberConverter.revert("1.2.3"); }).toThrow();
        });

        it("should refuse decimals with allowFloat: false, not truncate them", function () {
            numberConverter.allowFloat = false;
            expect(function () { numberConverter.revert("1.9"); }).toThrow();
            expect(numberConverter.revert("2")).toBe(2);
        });

        it("should refuse negative numbers with allowNegative: false", function () {
            numberConverter.allowNegative = false;
            expect(function () { numberConverter.revert("-1"); }).toThrow();
            expect(numberConverter.revert("1")).toBe(1);
            numberConverter.allowNegative = true;
            expect(numberConverter.revert("-1")).toBe(-1);
            expect(numberConverter.revert("\u22121")).toBe(-1);
        });

        it("should accept a number", function () {
            expect(numberConverter.revert(3)).toBe(3);
        });

        it("should read back what it shows, in every locale", function () {
            var values = [0, 1.5, -2.25, 1234567.89, 0.07];
            numberConverter.decimals = 2;
            LOCALES.forEach(function (locale) {
                numberConverter.locale = locale;
                values.forEach(function (value) {
                    expect(numberConverter.revert(numberConverter.convert(value))).toBe(value);
                });
            });
        });
    });

    describe("shorten", function () {
        function compact(locale, value, decimals) {
            return intl(locale, value, {notation: "compact", compactDisplay: "short", maximumFractionDigits: decimals});
        }

        beforeEach(function () {
            numberConverter.shorten = true;
        });

        it("should keep its en-US results", function () {
            expect(numberConverter.convert(100.0102)).toBe("100.01");
            numberConverter.decimals = 3;
            expect(numberConverter.convert(1001.920304)).toBe("1.002K");
            numberConverter.decimals = 2;
            expect(numberConverter.convert(1509000.920304)).toBe("1.51M");
            expect(numberConverter.convert(-1000000)).toBe("-1M");
            expect(numberConverter.convert("100000")).toBe("100K");
        });

        it("should abbreviate the way the locale does", function () {
            LOCALES.concat(["tr-TR", "ko-KR", "es-ES"]).forEach(function (locale) {
                numberConverter.locale = locale;
                [1500, 12345, 1509000.92, 2.5e9, -1509000].forEach(function (value) {
                    expect(numberConverter.convert(value)).toBe(compact(locale, value, 2));
                });
            });
        });

        it("should write German millions as Mio. and leave thousands unabbreviated", function () {
            numberConverter.locale = "de-DE";
            expect(/^1,51\sMio\.$/.test(numberConverter.convert(1509000.92))).toBe(true);
            expect(numberConverter.convert(12345)).toBe("12.345");
        });

        it("should not read B as billion in Turkish, where it means thousand", function () {
            numberConverter.locale = "tr-TR";
            expect(/^1,5\sB$/.test(numberConverter.convert(1500))).toBe(true);
            expect(numberConverter.revert(numberConverter.convert(1500))).toBe(1500);
        });

        it("should not pad with zeros, even with forceDecimals", function () {
            numberConverter.forceDecimals = true;
            expect(numberConverter.convert(100000)).toBe("100K");
        });

        it("should show whole abbreviated numbers with decimals: 0", function () {
            numberConverter.decimals = 0;
            expect(numberConverter.convert(1509000)).toBe("2M");
        });

        it("should no longer use SI prefixes for small values", function () {
            expect(numberConverter.convert(0.05)).toBe("0.05");
        });

        it("should default to the user's locale", function () {
            var defaultConverter = new NumberConverter();
            defaultConverter.shorten = true;
            Locale.userLocales = ["de-DE"];
            expect(defaultConverter.convert(1509000.92)).toBe(compact("de-DE", 1509000.92, 2));
        });

        it("should read the locale's abbreviations back", function () {
            expect(numberConverter.revert("1.51M")).toBe(1510000);
            expect(numberConverter.revert("1.5K")).toBe(1500);
            expect(numberConverter.revert("-2B")).toBe(-2000000000);
            numberConverter.locale = "de-DE";
            expect(numberConverter.revert("1,51 Mio.")).toBe(1510000);
            expect(numberConverter.revert("2,5\u00a0Mrd.")).toBe(2500000000);
            numberConverter.locale = "fr-FR";
            expect(numberConverter.revert("1,5\u202fk")).toBe(1500);
            numberConverter.locale = "ja-JP";
            expect(numberConverter.revert("150.9万")).toBe(1509000);
            numberConverter.locale = "hi-IN";
            expect(numberConverter.revert(compact("hi-IN", 1510000, 2))).toBe(1510000);
            numberConverter.locale = "ar-EG";
            expect(numberConverter.revert(compact("ar-EG", -1510000, 2))).toBe(-1510000);
        });

        it("should read abbreviations in any case and spacing", function () {
            expect(numberConverter.revert("1.5k")).toBe(1500);
            expect(numberConverter.revert(" 1.5 K ")).toBe(1500);
            numberConverter.locale = "de-DE";
            expect(numberConverter.revert("1,5mio.")).toBe(1500000);
        });

        it("should still read plain numbers", function () {
            expect(numberConverter.revert("1,234.5")).toBe(1234.5);
            numberConverter.locale = "de-DE";
            expect(numberConverter.revert("12.345")).toBe(12345);
        });

        it("should read back what it shows, in every locale", function () {
            var values = [1510000, 2500000000, 12300, -3200, 950];
            LOCALES.concat(["tr-TR", "ko-KR", "es-ES"]).forEach(function (locale) {
                numberConverter.locale = locale;
                values.forEach(function (value) {
                    expect(numberConverter.revert(numberConverter.convert(value))).toBe(value);
                });
            });
        });

        it("should refuse abbreviations of other locales and text that isn't a number", function () {
            numberConverter.locale = "de-DE";
            expect(function () { numberConverter.revert("1.5K"); }).toThrow();
            numberConverter.locale = "en-US";
            expect(function () { numberConverter.revert("1,5 Mio."); }).toThrow();
            expect(function () { numberConverter.revert("M"); }).toThrow();
            expect(function () { numberConverter.revert("1.5X"); }).toThrow();
            expect(function () { numberConverter.revert("abcK"); }).toThrow();
        });

        it("should apply allowNegative and allowFloat to the abbreviated value", function () {
            numberConverter.allowNegative = false;
            expect(function () { numberConverter.revert("-1.5K"); }).toThrow();
            numberConverter.allowNegative = true;
            numberConverter.allowFloat = false;
            expect(numberConverter.revert("1.5K")).toBe(1500);
            expect(function () { numberConverter.revert("1.0005K"); }).toThrow();
        });

        it("should read abbreviations only with shorten", function () {
            numberConverter.shorten = false;
            expect(function () { numberConverter.revert("1.5K"); }).toThrow();
        });
    });

    describe("NumberValidator", function () {
        it("should use its locale", function () {
            var validator = new NumberValidator();
            validator.locale = "de-DE";
            expect(validator.validate("1,5")).toBe(1.5);
            expect(validator.validate("12abc").message).toBe("Invalid Number");
        });

        it("should parse with parseLocalizedNumber", function () {
            expect(parseLocalizedNumber("1.234,5", "de-DE")).toBe(1234.5);
            expect(isNaN(parseLocalizedNumber("12abc", "en-US"))).toBe(true);
        });

        it("should parse abbreviated numbers with parseCompactNumber, and nothing else", function () {
            expect(parseCompactNumber("1,51 Mio.", "de-DE")).toBe(1510000);
            expect(isNaN(parseCompactNumber("1234", "en-US"))).toBe(true);
        });
    });
});
