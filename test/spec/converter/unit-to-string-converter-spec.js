/*
 * UnitToStringConverter. Units are created as plain objects of the model's
 * Unit class, without the main service or descriptors.
 */
var UnitToStringConverter = require("mod/data/converter/unit-to-string-converter").UnitToStringConverter,
    Unit = require("mod/data/model/unit").Unit;

describe("unit-to-string-converter-spec", function () {

    var converter, hour, millimeter, megameter, jobsPerHour;

    function unit(identifier, symbol, name, conversionFactor) {
        var result = new Unit();
        result.identifier = identifier;
        result.symbol = symbol;
        result.name = name;
        result.conversionFactor = conversionFactor;
        return result;
    }

    beforeEach(function () {
        converter = new UnitToStringConverter();
        hour = unit("hour", "h", "hour", "3600");
        millimeter = unit("millimeter", "mm", "millimeter", "0.001");
        megameter = unit("megameter", "Mm", "megameter", "1000000");
        jobsPerHour = unit("jobsPerHour", "JPH", "jobs per hour", "1/3600");
        converter.units = [hour, millimeter, megameter, jobsPerHour];
    });

    describe("convert", function () {
        it("should write a unit's symbol", function () {
            expect(converter.convert(hour)).toBe("h");
            expect(converter.convert(jobsPerHour)).toBe("JPH");
        });

        it("should write a unit's name with style name", function () {
            converter.style = "name";
            expect(converter.convert(jobsPerHour)).toBe("jobs per hour");
        });

        it("should fall back to the other one when one isn't set", function () {
            var unnamed = unit("x", "X");
            var noSymbol = unit("y", undefined, "widget");
            expect(converter.convert(noSymbol)).toBe("widget");
            converter.style = "name";
            expect(converter.convert(unnamed)).toBe("X");
        });

        it("should write nothing for an empty symbol", function () {
            expect(converter.convert(unit("one", "", "one", "1"))).toBe("");
        });

        it("should write nothing without a unit", function () {
            expect(converter.convert(null)).toBe("");
            expect(converter.convert(undefined)).toBe("");
        });
    });

    describe("revert", function () {
        it("should find a unit by its symbol", function () {
            expect(converter.revert("h")).toBe(hour);
            expect(converter.revert(" JPH ")).toBe(jobsPerHour);
        });

        it("should match symbols exactly, so mm isn't Mm", function () {
            expect(converter.revert("mm")).toBe(millimeter);
            expect(converter.revert("Mm")).toBe(megameter);
        });

        it("should find a unit by its name, ignoring case and extra spaces", function () {
            expect(converter.revert("Jobs  per\u00a0hour")).toBe(jobsPerHour);
        });

        it("should throw for an unknown unit", function () {
            expect(function () { converter.revert("parsec"); }).toThrow();
        });

        it("should throw without units to choose from", function () {
            converter.units = null;
            expect(function () { converter.revert("h"); }).toThrow();
        });

        it("should read back what it writes", function () {
            converter.units.forEach(function (each) {
                expect(converter.revert(converter.convert(each))).toBe(each);
            });
            converter.style = "name";
            converter.units.forEach(function (each) {
                expect(converter.revert(converter.convert(each))).toBe(each);
            });
        });
    });
});
