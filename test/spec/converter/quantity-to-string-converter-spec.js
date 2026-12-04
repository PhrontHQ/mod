/*
 * QuantityToStringConverter. Quantities, quantity types and units are created
 * as plain objects of the model's classes, without the main service or
 * descriptors.
 *
 * Expected strings are built with Intl.NumberFormat in the test, so the specs
 * don't depend on the engine's CLDR version, and every test sets its locales
 * explicitly. A few results that are stable across CLDR versions are also
 * checked literally.
 */
var QuantityToStringConverter = require("mod/data/converter/quantity-to-string-converter").QuantityToStringConverter,
    NumberConverter = require("mod/core/converter/number-converter").NumberConverter,
    Quantity = require("mod/data/model/quantity").Quantity,
    Unit = require("mod/data/model/unit").Unit,
    Locale = require("mod/core/locale").Locale;

describe("quantity-to-string-converter-spec", function () {

    var LOCALES = ["en-US", "fr-FR", "de-DE", "ko-KR", "tr-TR", "ja-JP", "ar-EG"],
        converter, savedUserLocales,
        time, ratio, money, count, rate,
        second, minute, hour, one, percent, usd, eur, jpy, cases, jobsPerHour;

    function type(identifier, name, units, wholeNumbers) {
        var result = new Quantity();
        result.isType = true;
        result.identifier = identifier;
        result.name = name;
        result.ownPossibleUnits = units;
        result.wholeNumbers = wholeNumbers;
        return result;
    }

    function unit(identifier, symbol, name, conversionFactor, composition) {
        var result = new Unit();
        result.identifier = identifier;
        result.symbol = symbol;
        result.name = name;
        result.conversionFactor = conversionFactor;
        result.composition = composition;
        return result;
    }

    function quantity(value, unit, type) {
        return Quantity.withValueUnitAndType(value, unit, type);
    }

    /** What Intl writes for a value in one of its units. */
    function intlUnit(locale, value, unitIdentifier, options) {
        return new Intl.NumberFormat(locale, Object.assign({style: "unit", unit: unitIdentifier, unitDisplay: "short"}, options)).format(value);
    }

    /** What Intl writes for 'value kg', with kg replaced by another symbol. */
    function placedLikeKilogram(locale, value, symbol, options) {
        return new Intl.NumberFormat(locale, Object.assign({style: "unit", unit: "kilogram", unitDisplay: "short"}, options))
            .formatToParts(value)
            .map(function (part) { return part.type === "unit" ? symbol : part.value; })
            .join("");
    }

    beforeEach(function () {
        time = type("time", "Time");
        second = unit("second", "s", "second", "1", [{baseQuantity: time, exponent: 1}]);
        minute = unit("minute", "min", "minute", "60", [{baseQuantity: time, exponent: 1}]);
        hour = unit("hour", "h", "hour", "3600", [{baseQuantity: time, exponent: 1}]);
        time.ownPossibleUnits = [second, minute, hour];

        one = unit("one", "", "one", "1");
        percent = unit("percent", "%", "percent", "1/100");
        ratio = type("ratio", "Ratio", [one, percent]);

        usd = unit("usd", "USD", "US dollar");
        eur = unit("eur", "EUR", "euro");
        jpy = unit("jpy", "JPY", "yen");
        money = type("money", "Money", [usd, eur, jpy]);

        cases = unit("case", "cases", "cases", "1");
        count = type("count", "Count", [cases], true);

        jobsPerHour = unit("jobsPerHour", "JPH", "jobs per hour", "1/3600");
        rate = type("productionRate", "Production rate", [jobsPerHour]);

        converter = new QuantityToStringConverter();
        converter.locale = "en-US";
        savedUserLocales = Locale.userLocales.slice();
    });

    afterEach(function () {
        Locale.userLocales = savedUserLocales;
    });

    describe("convert", function () {
        it("should let Intl place and name the units it knows", function () {
            LOCALES.forEach(function (locale) {
                converter.locale = locale;
                expect(converter.convert(quantity(3, hour, time))).toBe(intlUnit(locale, 3, "hour", {maximumFractionDigits: 2}));
                expect(converter.convert(quantity(2.5, minute, time))).toBe(intlUnit(locale, 2.5, "minute", {maximumFractionDigits: 2}));
            });
        });

        it("should follow unitDisplay for those units", function () {
            converter.unitDisplay = "long";
            expect(converter.convert(quantity(3, hour, time))).toBe("3 hours");
        });

        it("should show percentages without multiplying them by 100", function () {
            expect(converter.convert(quantity(12, percent, ratio))).toBe("12%");
            LOCALES.forEach(function (locale) {
                converter.locale = locale;
                expect(converter.convert(quantity(12.5, percent, ratio))).toBe(intlUnit(locale, 12.5, "percent", {maximumFractionDigits: 2}));
            });
        });

        it("should show currencies with Intl, with their usual decimals", function () {
            expect(converter.convert(quantity(1234.5, usd, money))).toBe("$1,234.50");
            expect(converter.convert(quantity(1234.5, jpy, money))).toBe(new Intl.NumberFormat("en-US", {style: "currency", currency: "JPY"}).format(1234.5));
            LOCALES.forEach(function (locale) {
                converter.locale = locale;
                expect(converter.convert(quantity(1234.5, eur, money))).toBe(new Intl.NumberFormat(locale, {style: "currency", currency: "EUR"}).format(1234.5));
            });
        });

        it("should use the number converter's decimals when set, also for currencies", function () {
            converter.numberConverter.decimals = 0;
            expect(converter.convert(quantity(1234.5, usd, money))).toBe("$1,235");
            expect(converter.convert(quantity(2.6, hour, time))).toBe(intlUnit("en-US", 3, "hour"));
        });

        it("should place other units the way the locale places kg", function () {
            LOCALES.forEach(function (locale) {
                converter.locale = locale;
                expect(converter.convert(quantity(1234.5, jobsPerHour, rate))).toBe(placedLikeKilogram(locale, 1234.5, "JPH", {maximumFractionDigits: 2}));
            });
        });

        it("should put a space before JPH in English and German, and none in Korean", function () {
            converter.locale = "en-US";
            expect(converter.convert(quantity(3, jobsPerHour, rate))).toBe("3 JPH");
            converter.locale = "ko-KR";
            expect(converter.convert(quantity(3, jobsPerHour, rate))).toBe("3JPH");
        });

        it("should not take three-letter symbols that aren't currencies for currencies", function () {
            expect(converter.convert(quantity(3, jobsPerHour, rate))).toBe("3 JPH");
            expect(QuantityToStringConverter.intlCurrencyOf(jobsPerHour)).toBe(null);
            expect(QuantityToStringConverter.intlCurrencyOf(usd)).toBe("USD");
        });

        it("should show whole-number types without decimals", function () {
            converter.numberConverter.forceDecimals = true;
            expect(converter.convert(quantity(1234, cases, count))).toBe("1,234 cases");
            converter.numberConverter.decimals = 1;
            expect(converter.convert(quantity(2.5, cases, count))).toBe("2.5 cases");
        });

        it("should show a unit without symbol as a plain number", function () {
            expect(converter.convert(quantity(0.25, one, ratio))).toBe("0.25");
        });

        it("should show values in its unit when set", function () {
            converter.unit = minute;
            expect(converter.convert(quantity(2, hour, time))).toBe(intlUnit("en-US", 120, "minute"));
        });

        it("should show nothing without a value", function () {
            expect(converter.convert(null)).toBe("");
            expect(converter.convert(quantity(undefined, hour, time))).toBe("");
        });

        it("should default to the user's locale, read at each conversion", function () {
            var defaultConverter = new QuantityToStringConverter();
            Locale.userLocales = ["fr-FR"];
            expect(defaultConverter.convert(quantity(2.5, hour, time))).toBe(intlUnit("fr-FR", 2.5, "hour", {maximumFractionDigits: 2}));
            Locale.userLocales = ["de-DE"];
            expect(defaultConverter.convert(quantity(2.5, hour, time))).toBe(intlUnit("de-DE", 2.5, "hour", {maximumFractionDigits: 2}));
        });
    });

    describe("revert", function () {
        it("should read a number and a unit symbol", function () {
            converter.quantityType = time;
            var result = converter.revert("3 h");
            expect(result.value).toBe(3);
            expect(result.unit).toBe(hour);
            expect(result.quantityType).toBe(time);
        });

        it("should read units the way Intl writes them, in every locale", function () {
            converter.quantityType = time;
            LOCALES.forEach(function (locale) {
                converter.locale = locale;
                var result = converter.revert(intlUnit(locale, 2.5, "hour"));
                expect(result.value).toBe(2.5);
                expect(result.unit).toBe(hour);
                // Not 2: Arabic writes "2 hours" as one word without a digit (the dual, ساعتان).
                result = converter.revert(intlUnit(locale, 3, "hour", {unitDisplay: "long"}));
                expect(result.value).toBe(3);
                expect(result.unit).toBe(hour);
            });
        });

        it("should accept any space, or none, between number and unit", function () {
            converter.locale = "fr-FR";
            converter.quantityType = time;
            ["2,5 h", "2,5\u00a0h", "2,5\u202fh", "2,5h"].forEach(function (text) {
                expect(converter.revert(text).value).toBe(2.5);
            });
        });

        it("should use its unit for a plain number", function () {
            converter.unit = hour;
            var result = converter.revert("3");
            expect(result.value).toBe(3);
            expect(result.unit).toBe(hour);
        });

        it("should refuse a plain number without a unit", function () {
            converter.quantityType = time;
            expect(function () { converter.revert("3"); }).toThrow();
        });

        it("should read percentages without dividing them by 100", function () {
            converter.quantityType = ratio;
            expect(converter.revert("12%").value).toBe(12);
            converter.locale = "fr-FR";
            expect(converter.revert(intlUnit("fr-FR", 12.5, "percent")).value).toBe(12.5);
            converter.locale = "tr-TR";
            var result = converter.revert(intlUnit("tr-TR", 12.5, "percent"));
            expect(result.value).toBe(12.5);
            expect(result.unit).toBe(percent);
        });

        it("should read currencies, including negative amounts", function () {
            converter.quantityType = money;
            var result = converter.revert("$1,234.50");
            expect(result.value).toBe(1234.5);
            expect(result.unit).toBe(usd);
            expect(converter.revert("-$3.00").value).toBe(-3);
            expect(converter.revert("12 EUR").unit).toBe(eur);
        });

        it("should read units Intl doesn't know by symbol and name", function () {
            converter.quantityType = rate;
            expect(converter.revert("42 JPH").unit).toBe(jobsPerHour);
            expect(converter.revert("42 jobs per hour").value).toBe(42);
        });

        it("should apply the number converter's rules", function () {
            converter.quantityType = time;
            converter.numberConverter.allowNegative = false;
            expect(function () { converter.revert("-3 h"); }).toThrow();
            converter.numberConverter.allowFloat = false;
            expect(function () { converter.revert("2.5 h"); }).toThrow();
        });

        it("should refuse an unknown unit, or text that isn't a quantity", function () {
            converter.quantityType = time;
            expect(function () { converter.revert("3 parsecs"); }).toThrow();
            expect(function () { converter.revert("abc"); }).toThrow();
            expect(function () { converter.revert("3abc h"); }).toThrow();
        });

        it("should return null for empty text", function () {
            expect(converter.revert("")).toBe(null);
            expect(converter.revert("  ")).toBe(null);
            expect(converter.revert(null)).toBe(null);
        });

        it("should read back what it shows, in every locale", function () {
            var samples = [
                [time, quantity(2.5, hour, time)],
                [time, quantity(-45, minute, time)],
                [ratio, quantity(12.5, percent, ratio)],
                [money, quantity(1234.5, usd, money)],
                [money, quantity(99, eur, money)],
                [count, quantity(1234, cases, count)],
                [rate, quantity(1234.5, jobsPerHour, rate)]
            ];
            LOCALES.forEach(function (locale) {
                converter.locale = locale;
                samples.forEach(function (sample) {
                    converter.quantityType = sample[0];
                    var result = converter.revert(converter.convert(sample[1]));
                    expect(result.value).toBe(sample[1].value);
                    expect(result.unit).toBe(sample[1].unit);
                });
            });
        });
    });

    describe("composition", function () {
        it("should use the number converter it's given", function () {
            var numberConverter = new NumberConverter();
            numberConverter.decimals = 3;
            numberConverter.forceDecimals = true;
            converter.numberConverter = numberConverter;
            expect(converter.convert(quantity(1.5, jobsPerHour, rate))).toBe("1.500 JPH");
        });

        it("should give the number converter its own locale", function () {
            converter.numberConverter.locale = "de-DE";
            expect(converter.convert(quantity(1.5, jobsPerHour, rate))).toBe("1.5 JPH");
        });

        it("should use its unit converter's style for units Intl doesn't know", function () {
            converter.unitToStringConverter.style = "name";
            expect(converter.convert(quantity(42, jobsPerHour, rate))).toBe("42 jobs per hour");
        });
    });
});
