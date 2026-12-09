const { SerializedDataService } = require("mod/data/service/serialized-data-service.mod/serialized-data-service");
const { defaultEventManager } = require("mod/core/event/event-manager");
const { Target } = require("mod/core/target");
const { DataService } = require("mod/data/service/data-service");
const { DataQuery } = require("mod/data/model/data-query");
const { Criteria } = require("mod/core/criteria");
const Deserializer = require("mod/core/serialization/deserializer/montage-deserializer").MontageDeserializer;
const CategoryDescriptor = require("spec/data/logic/model/category.mjson").montageObject;
const MovieDescriptor = require("spec/data/logic/model/movie.mjson").montageObject;

const Country = require("mod/data/model/country.mjson").montageObject;

describe("SerializedDataService", () => {
    let serializedDataService;
    let mainService;
    let previousApplicationMainService;
    let previousDataServiceMainService;

    let previousApplication;

    beforeAll(async () => {
        previousApplication = defaultEventManager.application;
        //The Node runner has no Application, data services need one
        if (!previousApplication) {
            defaultEventManager.application = new Target();
        }

        const application = defaultEventManager.application;

        previousApplicationMainService = application.mainService;
        previousDataServiceMainService = DataService.mainService;

        mainService = new DataService();
        mainService.isUniquing = true;
        serializedDataService = new SerializedDataService();
        application.mainService = mainService;
        DataService.mainService = mainService;

        // Register some instances for testing
        // Locations come with this package's require, as there's no global require in Node
        serializedDataService.registerTypeForInstancesLocation(Country, {
            location: "spec/data/logic/instance/country/countries.mjson",
            require,
        });
        serializedDataService.registerTypeForInstancesLocation(MovieDescriptor, {
            location: "spec/data/logic/instance/movie/main.mjson",
            require,
        });
        serializedDataService.registerTypeForInstancesLocation(CategoryDescriptor, {
            location: "spec/data/logic/instance/category/main.mjson",
            require,
        });

        await mainService.registerChildService(serializedDataService, [Country, MovieDescriptor, CategoryDescriptor]);

        // FIXME: temporary workaround to ensure the child service has the type registered
        // @benoit: What am I missing here?
        serializedDataService.types.push(Country);
        serializedDataService.types.push(MovieDescriptor);
        serializedDataService.types.push(CategoryDescriptor);
    });

    afterAll(() => {
        defaultEventManager.application.mainService = previousApplicationMainService;
        DataService.mainService = previousDataServiceMainService;
        if (!previousApplication) {
            defaultEventManager.application = previousApplication;
        }
    });

    it("can deserialize instances for multiple types", (done) => {
        let deserializer = new Deserializer(),
            serialization = {
                root: {
                    prototype: "mod/data/service/serialized-data-service.mod",
                    values: {
                        identifier: "FooBarDataService",
                        name: "FooBarDataService",
                        exportName: "SerializedDataService",
                        types: [{ "@": "CategoryDescriptor" }, { "@": "MovieDescriptor" }],
                        instances: [
                            {
                                type: { "@": "CategoryDescriptor" },
                                moduleId: "spec/data/logic/instance/category/main.mjson",
                            },
                            {
                                type: { "@": "MovieDescriptor" },
                                moduleId: "spec/data/logic/instance/movie/main.mjson",
                            },
                        ],
                    },
                },

                CategoryDescriptor: {
                    object: "spec/data/logic/model/category.mjson",
                },

                MovieDescriptor: {
                    object: "spec/data/logic/model/movie.mjson",
                },
            },
            serializationString = JSON.stringify(serialization);

        deserializer.init(serializationString, require);

        deserializer
            .deserializeObject()
            .then(function (root) {
                expect(Object.getPrototypeOf(root)).toBe(SerializedDataService.prototype);
                expect(root._typeToLocation.size).toBe(2);
                expect(root._typeToLocation.get(CategoryDescriptor)).toBe(
                    "spec/data/logic/instance/category/main.mjson"
                );
                expect(root._typeToLocation.get(MovieDescriptor)).toBe("spec/data/logic/instance/movie/main.mjson");
            })
            .catch(function (reason) {
                fail(reason);
            })
            .finally(function () {
                done();
            });
    });

    it("should handle read operations", async () => {
        // Act
        const countries = await mainService.fetchData(Country);

        // Assert
        expect(countries.length).toBe(5);

        const movies = await mainService.fetchData(MovieDescriptor);

        // Assert
        expect(movies.length).toBe(2);
    });

    it("should handle read operations with criteria", async () => {
        // Arrange
        const criteria = new Criteria().initWithExpression("name == $.name", {
            name: "France",
        });
        const query = DataQuery.withTypeAndCriteria(Country, criteria);

        // Act
        const countries = await mainService.fetchData(query);

        // Assert
        expect(countries.length).toBe(1);
        expect(countries[0].name).toBe("France");
    });

    describe("primary key criteria", () => {
        const franceIdentifier = "019a4966-4801-7c9b-8e2b-76c3c03458f2",
            japanIdentifier = "019a4966-4801-715d-add3-699fcb79540f",
            italyIdentifier = "019a4966-4801-7515-b9a9-d9685f755f94";

        it("maps an id criteria to the instances' primary key", async () => {
            const query = DataQuery.withTypeAndCriteria(Country, Criteria.withExpression("id == $", franceIdentifier));

            const countries = await mainService.fetchData(query);

            expect(countries.length).toBe(1);
            expect(countries[0].name).toBe("France");
        });

        it("maps id criteria combined with or", async () => {
            const criteria = Criteria.or([
                Criteria.withExpression("id == $", franceIdentifier),
                Criteria.withExpression("id == $", japanIdentifier),
                Criteria.withExpression("identifier == $identifier", { identifier: italyIdentifier }),
            ]);
            const query = DataQuery.withTypeAndCriteria(Country, criteria);

            const countries = await mainService.fetchData(query);

            expect(countries.map((country) => country.name).sort()).toEqual(["France", "Italy", "Japan"]);
        });

        it("gives each combined id read operation its own object", async () => {
            const franceQuery = DataQuery.withTypeAndCriteria(Country, Criteria.withExpression("id == $", franceIdentifier)),
                japanQuery = DataQuery.withTypeAndCriteria(Country, Criteria.withExpression("id == $", japanIdentifier));

            const [france, japan] = await Promise.all([mainService.fetchData(franceQuery), mainService.fetchData(japanQuery)]);

            expect(france.map((country) => country.name)).toEqual(["France"]);
            expect(japan.map((country) => country.name)).toEqual(["Japan"]);
        });

        it("returns no object for an unknown id", async () => {
            const query = DataQuery.withTypeAndCriteria(Country, Criteria.withExpression("id == $", "unknown"));

            const countries = await mainService.fetchData(query);

            expect(countries.length).toBe(0);
        });

        describe("mapping", () => {
            let instances;

            beforeEach(() => {
                instances = [
                    { dataIdentifier: { primaryKey: "abc" }, name: "withPrimaryKey" },
                    { identifier: "def", name: "withIdentifier" },
                    { identifier: "ghi", name: "withOtherIdentifier" },
                    { dataIdentifier: { primaryKey: "zzz" }, identifier: "abc", name: "primaryKeyWins" },
                ];
            });

            const namesMatching = (criteria) =>
                instances.filter(serializedDataService._mapCriteria(criteria).predicateFunction).map((instance) => instance.name);

            it("maps id to the primary key, falling back to identifier", () => {
                expect(namesMatching(Criteria.withExpression("id == $", "abc"))).toEqual(["withPrimaryKey"]);
                expect(namesMatching(Criteria.withExpression("id == $id", { id: "def" }))).toEqual(["withIdentifier"]);
            });

            it("maps every id of criteria combined with or, whatever their aliased parameters", () => {
                const criteria = Criteria.or([
                    Criteria.withExpression("id == $", "abc"),
                    Criteria.withExpression("id == $", "def"),
                    Criteria.withExpression("$.has(identifier)", ["ghi"]),
                ]);

                expect(serializedDataService.shouldOverrideCriteria(criteria)).toBe(true);
                expect(namesMatching(criteria)).toEqual(["withPrimaryKey", "withIdentifier", "withOtherIdentifier"]);
            });

            it("keeps the parameters and name of the original criteria", () => {
                const criteria = Criteria.or([Criteria.withExpression("id == $", "abc"), Criteria.withExpression("id == $", "def")]);
                criteria.name = "RawDataServiceCombinedCriteria";

                const mappedCriteria = serializedDataService._mapCriteria(criteria);

                expect(mappedCriteria).not.toBe(criteria);
                expect(mappedCriteria.parameters).toBe(criteria.parameters);
                expect(mappedCriteria.name).toBe("RawDataServiceCombinedCriteria");
                expect(criteria.expression).toBe("id == $p1 || id == $p2");
            });

            it("evaluates combined read criteria reading dataIdentifier on the object, others on the snapshot", () => {
                const value = { dataIdentifier: { primaryKey: "abc" }, name: "object" },
                    snapshot = { name: "snapshot" };

                expect(serializedDataService._combinedReadValueSatisfiesCriteria(value, snapshot, Criteria.withExpression("dataIdentifier.primaryKey == $", "abc"))).toBe(true);
                expect(serializedDataService._combinedReadValueSatisfiesCriteria(value, snapshot, Criteria.withExpression("id == $", "abc"))).toBe(true);
                expect(serializedDataService._combinedReadValueSatisfiesCriteria(value, snapshot, Criteria.withExpression("name == $", "snapshot"))).toBe(true);
                expect(serializedDataService._combinedReadValueSatisfiesCriteria(value, snapshot, Criteria.withExpression("name == $", "object"))).toBe(false);
                expect(serializedDataService._combinedReadValueSatisfiesCriteria(value, snapshot, Criteria.withExpression("name == $dataIdentifier", { dataIdentifier: "object" }))).toBe(false);
            });

            it("matches each combined read value to its own dataIdentifier criteria, though snapshots don't have it", () => {
                const franceDataIdentifier = serializedDataService.dataIdentifierForTypePrimaryKey(Country, "fr"),
                    japanDataIdentifier = serializedDataService.dataIdentifierForTypePrimaryKey(Country, "jp"),
                    france = { dataIdentifier: franceDataIdentifier },
                    japan = { dataIdentifier: japanDataIdentifier },
                    franceCriteria = Criteria.withExpression("dataIdentifier == $", franceDataIdentifier),
                    japanCriteria = Criteria.withExpression("dataIdentifier == $", japanDataIdentifier),
                    snapshot = { name: "snapshot" };

                // Each value matches its own criteria only
                expect(serializedDataService._combinedReadValueSatisfiesCriteria(france, snapshot, franceCriteria)).toBe(true);
                expect(serializedDataService._combinedReadValueSatisfiesCriteria(france, snapshot, japanCriteria)).toBe(false);
                expect(serializedDataService._combinedReadValueSatisfiesCriteria(japan, snapshot, japanCriteria)).toBe(true);
                expect(serializedDataService._combinedReadValueSatisfiesCriteria(japan, snapshot, franceCriteria)).toBe(false);

                // The snapshot alone couldn't tell them apart
                expect(franceCriteria.evaluate(snapshot)).toBe(false);
            });

            it("does not map id read on another object or on parameters", () => {
                expect(serializedDataService.shouldOverrideCriteria(Criteria.withExpression("category.id == $", "abc"))).toBe(false);
                expect(serializedDataService.shouldOverrideCriteria(Criteria.withExpression("name == $id", { id: "abc" }))).toBe(false);
            });
        });

        it("leaves criteria not using id or identifier untouched", () => {
            const criteria = Criteria.withExpression("name == $name", { name: "France" });

            expect(serializedDataService.shouldOverrideCriteria(criteria)).toBe(false);
            expect(serializedDataService._mapCriteria(criteria)).toBe(criteria);
        });
    });

    it("can handle readOperation with readExpression", async () => {
        const criteria = new Criteria().initWithExpression("title == $.title", {
            title: "The Shining",
        });
        const query = DataQuery.withTypeAndCriteria(MovieDescriptor, criteria);
        query.readExpressions = ["category"];

        // Act
        const categories = await mainService.fetchData(query);

        // Assert
        expect(categories.length).toBe(1);
        expect(categories[0].name).toBe("Horror");
    })

    it("can gracefully handle readOperation with readExpression when it can't find source object", (done) => {
        const criteria = new Criteria().initWithExpression("title == $.title", {
            title: "The Shawshank Redemption",
        });
        const query = DataQuery.withTypeAndCriteria(MovieDescriptor, criteria);
        query.readExpressions = ["category"];

        // Act

        mainService.fetchData(query).then(function (categories) {
            // Assert
            expect(categories.length).toBe(0);
            done();
        }).catch((e) => {
            expect(!!e).toBe(false)
            done();
        });

        
    })
});
