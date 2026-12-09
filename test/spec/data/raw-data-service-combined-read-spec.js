var RawDataService = require("mod/data/service/raw-data-service").RawDataService,
    DataOperation = require("mod/data/service/data-operation").DataOperation,
    DataStream = require("mod/data/service/data-stream").DataStream,
    Criteria = require("mod/core/criteria").Criteria,
    Target = require("mod/core/target").Target,
    DataQuery = require("mod/data/model/data-query").DataQuery,
    DataObject = require("mod/data/model/data-object").DataObject,
    ObjectDescriptor = require("mod/core/meta/object-descriptor").ObjectDescriptor;

/*
    A RawDataService whose completion operation for a read is resolved before the read's
    stream is done, as RawDataService.handleReadCompletedOperation() does: it resolves the
    completion right away while rawDataDone() only completes the stream once mapping is over.
*/
class CompletesBeforeStreamDoneRawDataService extends RawDataService {

    constructor(rawDataByCriteria) {
        super();
        this.rawDataByCriteria = rawDataByCriteria;
        this.handledReadOperations = [];
    }

    get promisesReadCompletionOperation() {
        return true;
    }

    handlesType() {
        return true;
    }

    //Values are their own snapshots, so original read operations' criteria can be evaluated on them
    dataIdentifierForObject() {
        return undefined;
    }

    snapshotForObject(object) {
        return object;
    }

    _handleReadOperation(readOperation) {
        let values = this.rawDataByCriteria(readOperation.criteria),
            stream = readOperation.dataStream;

        this.handledReadOperations.push(readOperation);

        setTimeout(function () {
            stream.addData(values);
            stream.dataDone();
        }, 0);

        return Promise.resolve(this.responseOperationForReadOperation(readOperation, null, values));
    }
}

/*
    A RawDataService answering each read operation it handles, after a turn, by dispatching a completion operation
    for it, as RawDataServices do. Its values are already data objects (DataObject instances), so it doesn't need
    a mapping: handleReadUpdateOperation() adds them to the stream as is.
*/
class DispatchingRawDataService extends RawDataService {

    constructor(name, valuesByCriteria) {
        super();
        this.name = name;
        this.valuesByCriteria = valuesByCriteria;
        this.handledReadOperations = [];
        //Receives read operations dispatched on the types it's in the composedPath of
        this.addEventListener(DataOperation.Type.ReadOperation, this, false);
    }

    get promisesReadCompletionOperation() {
        return true;
    }

    handlesType() {
        return true;
    }

    dataIdentifierForObject() {
        return undefined;
    }

    snapshotForObject(object) {
        return object;
    }

    _handleReadOperation(readOperation) {
        let self = this;
        this.handledReadOperations.push(readOperation);

        return new Promise(function (resolve) {
            setTimeout(function () {
                let values = self.valuesByCriteria(readOperation.criteria),
                    responseOperation = values instanceof Error
                        ? self.responseOperationForReadOperation(readOperation, values, null)
                        : self.responseOperationForReadOperation(readOperation, null, values);

                readOperation.target.dispatchEvent(responseOperation);
                Promise.resolve(responseOperation.propagationPromise).then(function () {
                    resolve(responseOperation);
                });
            }, 0);
        });
    }
}

/*
    Stands in for a SynchronizationDataService, minus the synchronization: while a read operation hasn't been
    answered by each of the services handling it, it stops the propagation of empty or failed completions, so they
    don't settle the read operation's stream, and the read operation carries on to the next service.
*/
class CoordinatorTarget extends Target {

    constructor(services) {
        super();
        this.services = services;
        this.respondingServicesByReadOperation = new Map();
        this.capturedCompletions = [];
        this.addEventListener(DataOperation.Type.ReadCompletedOperation, this, true);
        this.addEventListener(DataOperation.Type.ReadFailedOperation, this, true);
    }

    _captureCompletion(completionOperation) {
        let readOperation = completionOperation.referrer,
            respondingServices;

        /*
            A combined read operation is private to the service that created it, its managingService: it's the only
            one handling it, so its completion is final. Like SynchronizationDataService.didAllChildServicesCompletedReadOperationForTarget(),
            we let it through so that service can complete its combined stream and distribute results.
        */
        if (readOperation.managingService) {
            return;
        }

        respondingServices = this.respondingServicesByReadOperation.get(readOperation);
        this.capturedCompletions.push(completionOperation);
        if (!respondingServices) {
            this.respondingServicesByReadOperation.set(readOperation, (respondingServices = new Set()));
        }
        respondingServices.add(completionOperation.rawDataService);

        let isEmptyHanded = completionOperation.type === DataOperation.Type.ReadFailedOperation || !completionOperation.data || completionOperation.data.length === 0;
        if (isEmptyHanded && respondingServices.size < this.services.length) {
            completionOperation.stopPropagation();
        }
    }

    captureReadCompletedOperation(readCompletedOperation) {
        this._captureCompletion(readCompletedOperation);
    }

    captureReadFailedOperation(readFailedOperation) {
        this._captureCompletion(readFailedOperation);
    }
}

function readOperationWithTypeAndCriteria(type, criteria) {
    let readOperation = new DataOperation();
    readOperation.type = DataOperation.Type.ReadOperation;
    readOperation.target = type;
    readOperation.criteria = criteria;
    //Like DataService.fetchData()'s streams, it has a query: completion handlers read its type
    readOperation.dataStream = new DataStream();
    readOperation.dataStream.query = DataQuery.withTypeAndCriteria(type, criteria);
    return readOperation;
}

//Fails fast instead of waiting for jasmine's timeout when a promise never settles
function settledWithin(promise, description) {
    return Promise.race([
        promise,
        new Promise(function (resolve, reject) {
            setTimeout(function () {
                reject(new Error(description + " did not settle"));
            }, 500);
        })
    ]);
}

/*
    A data object with the given properties. Results distributed from a combined read operation, and those
    the stand-in services dispatch, are told apart from raw data with instanceof DataObject.
*/
function countryWithProperties(properties) {
    return Object.assign(new DataObject(), properties);
}

//The values of countries matching criteria, or none when the service doesn't have any
function countriesMatching(countries) {
    return function (criteria) {
        return countries.filter(function (country) {
            return criteria.evaluate(country);
        });
    };
}

describe("RawDataService combined read operations", function () {
    var type, france, japan, service, franceReadOperation, japanReadOperation;

    beforeEach(function () {
        type = new ObjectDescriptor();
        type.name = "Country";
        france = countryWithProperties({id: "fr", name: "France"});
        japan = countryWithProperties({id: "jp", name: "Japan"});

        service = new CompletesBeforeStreamDoneRawDataService(countriesMatching([france, japan]));

        /*
            Results of the combined read operation are delivered to original read operations by dispatching
            a completion operation on their target, so the service needs to be in its composedPath.
            Setting it avoids computing it from an application's mainService, which specs don't have.
        */
        type.composedPath = [type, service];

        franceReadOperation = readOperationWithTypeAndCriteria(type, Criteria.withExpression("id == $", "fr"));
        japanReadOperation = readOperationWithTypeAndCriteria(type, Criteria.withExpression("id == $", "jp"));
    });

    it("combines read operations handled together into one", function () {
        var franceCompletion = service.handleReadOperation(franceReadOperation),
            japanCompletion = service.handleReadOperation(japanReadOperation);

        return settledWithin(Promise.all([franceCompletion, japanCompletion]), "read completions").then(function () {
            expect(service.handledReadOperations.length).toBe(1);
            expect(service.handledReadOperations[0]).not.toBe(franceReadOperation);
            expect(service.handledReadOperations[0]).not.toBe(japanReadOperation);
        });
    });

    it("completes each original stream with its own values when the combined completion precedes the combined stream", function () {
        service.handleReadOperation(franceReadOperation);
        service.handleReadOperation(japanReadOperation);

        return settledWithin(Promise.all([franceReadOperation.dataStream, japanReadOperation.dataStream]), "original streams").then(function (values) {
            expect(values[0]).toEqual([france]);
            expect(values[1]).toEqual([japan]);
        });
    });

    it("resolves each original completion with its own values when the combined completion precedes the combined stream", function () {
        var franceCompletion = service.handleReadOperation(franceReadOperation),
            japanCompletion = service.handleReadOperation(japanReadOperation);

        return settledWithin(Promise.all([franceCompletion, japanCompletion]), "read completions").then(function (completions) {
            expect(completions[0].type).toBe(DataOperation.Type.ReadCompletedOperation);
            expect(completions[0].referrer).toBe(franceReadOperation);
            expect(completions[0].data).toEqual([france]);
            expect(completions[0].data[0]).toBe(france);
            expect(completions[1].type).toBe(DataOperation.Type.ReadCompletedOperation);
            expect(completions[1].referrer).toBe(japanReadOperation);
            expect(completions[1].data).toEqual([japan]);
        });
    });

    it("dispatches a completion operation for each original read operation rather than completing their streams directly", function () {
        var dispatchedCompletions = [];

        spyOn(type, "dispatchEvent").and.callFake(function (operation) {
            dispatchedCompletions.push(operation);
            return Target.prototype.dispatchEvent.call(this, operation);
        });

        service.handleReadOperation(franceReadOperation);
        service.handleReadOperation(japanReadOperation);

        return settledWithin(Promise.all([franceReadOperation.dataStream, japanReadOperation.dataStream]), "original streams").then(function () {
            expect(dispatchedCompletions.map(function (operation) { return operation.referrer; })).toEqual([franceReadOperation, japanReadOperation]);
            expect(dispatchedCompletions[0].rawDataService).toBe(service);
            expect(dispatchedCompletions[0].type).toBe(DataOperation.Type.ReadCompletedOperation);
        });
    });

    it("completes each original stream empty when the combined read operation finds nothing and nobody else handles them", function () {
        service.rawDataByCriteria = function () {
            return [];
        };

        service.handleReadOperation(franceReadOperation);
        service.handleReadOperation(japanReadOperation);

        return settledWithin(Promise.all([franceReadOperation.dataStream, japanReadOperation.dataStream]), "original streams").then(function (values) {
            expect(values).toEqual([[], []]);
        });
    });

    it("rejects each original stream when the combined read operation fails and nobody else handles them", function () {
        var error = new Error("combined read failed");

        service._handleReadOperation = function (readOperation) {
            readOperation.dataStream.dataError(error);
            return Promise.resolve(this.responseOperationForReadOperation(readOperation, error, null));
        };

        service.handleReadOperation(franceReadOperation);
        service.handleReadOperation(japanReadOperation);

        return settledWithin(Promise.allSettled([franceReadOperation.dataStream, japanReadOperation.dataStream]), "original streams").then(function (results) {
            expect(results[0].status).toBe("rejected");
            expect(results[0].reason).toBe(error);
            expect(results[1].status).toBe("rejected");
            expect(results[1].reason).toBe(error);
        });
    });

    describe("handled by multiple services", function () {
        var destinationService, originService, coordinator;

        /*
            Dispatches the read operations on their target together, the way DataService.fetchData() does,
            so the EventManager hands them to each service in the composedPath in turn
        */
        function dispatchReadOperations() {
            type.dispatchEvent(franceReadOperation);
            type.dispatchEvent(japanReadOperation);
        }

        beforeEach(function () {
            //The destination combines the read operations, and doesn't have the countries
            destinationService = new DispatchingRawDataService("destination", countriesMatching([]));
            //The origin has them, and handles each read operation on its own
            originService = new DispatchingRawDataService("origin", countriesMatching([france, japan]));
            originService.combinesReadOperations = false;
            coordinator = new CoordinatorTarget([destinationService, originService]);

            //Bubble order is the composedPath's: destination, then origin. Capture order is the reverse: coordinator first.
            type.composedPath = [type, destinationService, originService, coordinator];
        });

        it("combines the read operations in the destination service", function () {
            dispatchReadOperations();

            return settledWithin(Promise.all([franceReadOperation.dataStream, japanReadOperation.dataStream]), "original streams").then(function () {
                expect(destinationService.handledReadOperations.length).toBe(1);
                expect(destinationService.handledReadOperations[0]).not.toBe(franceReadOperation);
            });
        });

        it("doesn't complete the original streams before the next service had a chance to handle the read operations", function () {
            var franceDataDone = spyOn(franceReadOperation.dataStream, "dataDone").and.callThrough(),
                japanDataDone = spyOn(japanReadOperation.dataStream, "dataDone").and.callThrough(),
                dataDoneCountsWhenOriginReceivedReadOperations = [],
                handleOriginReadOperation = originService._handleReadOperation;

            originService._handleReadOperation = function (readOperation) {
                dataDoneCountsWhenOriginReceivedReadOperations.push(readOperation.dataStream.dataDone.calls.count());
                return handleOriginReadOperation.call(this, readOperation);
            };

            dispatchReadOperations();

            return settledWithin(Promise.all([franceReadOperation.dataStream, japanReadOperation.dataStream]), "original streams").then(function () {
                expect(originService.handledReadOperations).toEqual([franceReadOperation, japanReadOperation]);
                expect(dataDoneCountsWhenOriginReceivedReadOperations).toEqual([0, 0]);
                expect(franceDataDone).toHaveBeenCalledTimes(1);
                expect(japanDataDone).toHaveBeenCalledTimes(1);
            });
        });

        it("resolves the original streams with the next service's results when the combined read operation finds nothing", function () {
            dispatchReadOperations();

            return settledWithin(Promise.all([franceReadOperation.dataStream, japanReadOperation.dataStream]), "original streams").then(function (values) {
                expect(values[0]).toEqual([france]);
                expect(values[1]).toEqual([japan]);
            });
        });

        it("lets the coordinator see an empty completion for each original read operation from the combining service", function () {
            dispatchReadOperations();

            return settledWithin(Promise.all([franceReadOperation.dataStream, japanReadOperation.dataStream]), "original streams").then(function () {
                var destinationCompletions = coordinator.capturedCompletions.filter(function (operation) {
                    return operation.rawDataService === destinationService;
                });

                expect(destinationCompletions.map(function (operation) { return operation.referrer; })).toEqual([franceReadOperation, japanReadOperation]);
                expect(destinationCompletions[0].data).toEqual([]);
                expect(destinationCompletions[0].propagationStopped).toBe(true);
            });
        });

        it("resolves the original streams with the next service's results when the combined read operation fails", function () {
            destinationService.valuesByCriteria = function () {
                return new Error("destination unavailable");
            };

            dispatchReadOperations();

            return settledWithin(Promise.all([franceReadOperation.dataStream, japanReadOperation.dataStream]), "original streams").then(function (values) {
                expect(values[0]).toEqual([france]);
                expect(values[1]).toEqual([japan]);
            });
        });

        it("resolves the original streams empty when no service finds anything", function () {
            originService.valuesByCriteria = countriesMatching([]);

            dispatchReadOperations();

            return settledWithin(Promise.all([franceReadOperation.dataStream, japanReadOperation.dataStream]), "original streams").then(function (values) {
                expect(values).toEqual([[], []]);
                expect(originService.handledReadOperations.length).toBe(2);
            });
        });
    });
});
