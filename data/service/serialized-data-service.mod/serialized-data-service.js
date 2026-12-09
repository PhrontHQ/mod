const RawDataService = require("../raw-data-service").RawDataService,
    Montage = require("core/core").Montage,
    DataObject = require("../../model/data-object").DataObject,
    DataOperation = require("../data-operation").DataOperation,
    DataQuery = require("../../model/data-query").DataQuery,
    Criteria = require("core/criteria").Criteria,
    KebabCaseConverter = require("core/converter/kebab-case-converter").KebabCaseConverter,
    parse = require("core/frb/parse");


    const assign = require("../../../core/frb/assign");

/*
    Property names that criteria use to designate an object's primary key, which serialized
    instances carry as dataIdentifier.primaryKey, or as identifier when they have no dataIdentifier
*/
const PRIMARY_KEY_PROPERTY_NAMES = new Set(["id", "identifier"]);
const primaryKeySyntax = parse("dataIdentifier.primaryKey ?? identifier");

/**
 * @class SerializedDataService
 * @extends RawDataService
 */
exports.SerializedDataService = class SerializedDataService extends RawDataService {
    constructor() {
        super();
        this._typeToLocation = new Map();
        this._typeToManagedSubtypes = new Map();
        this._dataInstancesPromiseByObjectDescriptor = new Map();
    }

    static {
        Montage.defineProperties(this.prototype, {
            needsRawDataTypeIdentificationCriteria: { value: true },
            // Checks that the serialized instances include objects  
            // when the propertyDescriptor has a valueDescriptor. Validation is 
            // expensive so this should only be enabled in development
            _isModelValidationEnabled: { value: false },
            defaultFetchDataTimeout: { value: undefined },
            _fetchDataTimeout: { value: undefined },
            _discoveredInstancesByType: { value: undefined },
            
        });
    }


    deserializedFromSerialization(label) {
        RawDataService.prototype.deserializedFromSerialization.call(this, label);
        
        this._childServiceRegistrationPromise.then(() => {
            this._populateTypeToSubtypesMap();
        });      
    }

    _populateTypeToSubtypesMap() {
        if (this._typeToManagedSubtypes.size === 0) {
            let typeSet = new Set(this.types);

            this.types.forEach((type) => {
                this._populateTypeToSubtypesMapForType(type, typeSet);
            });
        }
    }

    _populateTypeToSubtypesMapForType(type, typeSet) {
        if (!type.descendantDescriptors) {
            return;
        }

        let _typeSet = typeSet ?? new Set(this.types);
        type.descendantDescriptors.forEach((descendant) => {
            if (!_typeSet.has(descendant)) {
                return
            }
            if (!this._typeToManagedSubtypes.has(type)) {
                this._typeToManagedSubtypes.set(type, []);
            }
            this._typeToManagedSubtypes.get(type).push(descendant);
        });
    }

    registerTypeForInstancesLocation(dataType, location) {
        if (!location) {
            throw new Error("Both location must be provided");
        }

        this._typeToLocation.set(dataType, location);
    }

    _kebabTypeName(typeName) {
        this._typeNameConverter = this._typeNameConverter || new KebabCaseConverter();
        return this._typeNameConverter.convert(typeName);
    }

    primaryKeyForTypeRawData(type, rawData, dataOperation) {
        let dataIdentifier = this._snapshotToDataIdentifier.get(rawData);
        return dataIdentifier ? dataIdentifier.primaryKey : rawData.identifier;
    }
    /**
     * Returns the correct subtype for rawData if found, using rawDataTypeIdentificationCriteria.
     * 
     * @method
     * @argument {ObjectDescriptor} objectDescriptor  - The ObjectDescriptor to load data instances for
     * @returns {Promise(Array<dataInstanced>)} - A promise resolving to data instances of  objectDescriptor's type
     */
    dataInstancesPromiseForObjectDescriptor(objectDescriptor) {

        let dataInstancesPromiseForObjectDescriptor = this._dataInstancesPromiseByObjectDescriptor.get(objectDescriptor);
        if(!dataInstancesPromiseForObjectDescriptor) {
                let subtypes = this._typeToManagedSubtypes.get(objectDescriptor),
                    hierarchyInstancePromises;

                if (subtypes) {
                    hierarchyInstancePromises = subtypes.map((subtype) => {
                        return this.dataInstancesPromiseForObjectDescriptor(subtype);
                    });
                    hierarchyInstancePromises.push(this._dataInstancesPromiseForObjectDescriptor(objectDescriptor));
                    dataInstancesPromiseForObjectDescriptor = Promise.all(hierarchyInstancePromises).then((instances) => {
                        return instances.reduce((result, subInstances) => {
                            result.push.apply(result, subInstances);
                            return result;
                        }, []);
                    });
                } else {
                    dataInstancesPromiseForObjectDescriptor = this._dataInstancesPromiseForObjectDescriptor(objectDescriptor);
                }

                this._dataInstancesPromiseByObjectDescriptor.set(objectDescriptor, dataInstancesPromiseForObjectDescriptor);
                
        }
        return dataInstancesPromiseForObjectDescriptor;
    }

    get discoveredInstancesByType() {
        return this._discoveredInstancesByType || (this._discoveredInstancesByType = new Map());
    }

    /* return a Set */
    discoveredInstancesForType(anObjectDescriptor) {
        return this.discoveredInstancesByType.get(anObjectDescriptor);
    }

    registerDiscoveredInstancesForType(instances, anObjectDescriptor) {
        let  discoveredInstances = this.discoveredInstancesByType.get(anObjectDescriptor);
        if(!discoveredInstances) {
            this.discoveredInstancesByType.set(anObjectDescriptor, (discoveredInstances = new Set()));
        }

        for (let instance of instances) {
            this.registerDiscoveredInstanceForType(instance, anObjectDescriptor, discoveredInstances);
        }
        this._dataInstancesPromiseByObjectDescriptor.set(anObjectDescriptor, Promise.resolve(Array.from(discoveredInstances)));

        return discoveredInstances;
    }

    /*
        This method allows to gather objects part of the graphs but were not declared
        using the instances property that associate a type/object descriptor with a moduleId of
        a file containing serialized instances 
    */

    registerDiscoveredInstanceForType(instance, anObjectDescriptor, _discoveredInstances) {
        let  discoveredInstances = _discoveredInstances ?? this.discoveredInstancesByType.get(anObjectDescriptor);

        if(!discoveredInstances) {
            this.discoveredInstancesByType.set(anObjectDescriptor, (discoveredInstances = new Set()));
        }

        if(!discoveredInstances.has(instance)) {
            discoveredInstances.add(instance);

            //Override the cache if it's a call not from the loop, otherwise registerDiscoveredInstancesForType() does it
            if(!_discoveredInstances) {
                this._dataInstancesPromiseByObjectDescriptor.set(anObjectDescriptor, Promise.resolve(Array.from(discoveredInstances)));
            }

            //Clear the cache... but we need to clear the aggregates at parents as well...
        }


    }

    _dataInstancesPromiseForObjectDescriptor(objectDescriptor) {

        let discoveredInstances = this.discoveredInstancesForType(objectDescriptor);

        if(discoveredInstances) {
            /*
                Not ideal to create an Array every time here, but I think it's cached by dataInstancesPromiseForObjectDescriptor
                which is also a problem as 
            */
            return Promise.resolve(Array.from(discoveredInstances));
        } else {
            let location, _require;

            if (this._typeToLocation.has(objectDescriptor)) {
                location = this._typeToLocation.get(objectDescriptor);

                if (location.location) {
                    _require = location.require;
                    location = location.location;
                }
            }

            if (!_require) {
                _require = global.require;
            }

            if (!location) {
                location = `data/instance/${this._kebabTypeName(objectDescriptor.name)}/main.mjson`;
            }

            return _require
                .async(location)
                .then((module) => {
                    if (!module || !module.montageObject) {
                        throw new Error("Module not found or invalid module format: " + location);
                    }

                    let { montageObject: rawData } = module;

                    return rawData;
                }).then((rawData) => {
                    if (this._isModelValidationEnabled) {
                        this._validateRawDataForType(rawData, objectDescriptor);
                    }
                    return rawData;
                })
                .catch((error) => {
                    console.error("Error loading serialized data:", error);
                    throw error;
                });

        }

    }

    _validateRawDataForType(rawData, objectDescriptor) {
        for(rawObject of rawData) {
            this._validateRawDataObjectForType(rawObject, objectDescriptor);
        }
        // rawData.forEach((rawObject) => {
        //     this._validateRawDataObjectForType(rawObject, objectDescriptor);
        // });
    }

    _validateRawDataObjectForType(rawData, objectDescriptor) {
        let propertyDescriptors = objectDescriptor.propertyDescriptors,
            propertyDescriptor, value, valueType, expectedType,
            i, n;

        for (i = 0, n = propertyDescriptors.length; i < n; i++) {
            propertyDescriptor = propertyDescriptors[i];
            if (propertyDescriptor.valueDescriptor) {
                value = rawData[propertyDescriptor.name];
                expectedType = propertyDescriptor._valueDescriptorReference.name || "object";
                if (!value) {
                    continue;
                } if (!Array.isArray(value)) {
                    valueType = typeof value;
                    if (valueType !== "object") {
                        console.warn(`${objectDescriptor.name}.${propertyDescriptor.name} expects ${expectedType} and received ${valueType}`);
                    }
                } else if (value && value.length) {
                    valueType = typeof value[0];
                    
                    if (valueType !== "object") {
                        console.warn(`${objectDescriptor.name}.${propertyDescriptor.name} expects an array of ${expectedType} and received ${valueType}`);
                    }
                }
            }
        }
        
    }


    fetchRawObjectProperty(object, propertyName) {
        // let iDataInstanceIdentifier = object.dataIdentifier ? object.dataIdentifier : this.dataIdentifierForTypePrimaryKey(object.objectDescriptor, object.identifier),
        let iDataInstanceIdentifier = object.dataIdentifier,
            iRawData = this.snapshotForDataIdentifier(iDataInstanceIdentifier);



        if (!object._originDataSnapshot && propertyName == "originDataSnapshot") {
            object.originDataSnapshot = {};
            object.originDataSnapshot[this.identifier] = iRawData;
            return this.nullPromise;
        }

        //Find deserialized counterpart of object in memory. 
        //Assign object[propertyName] = deserializedObject[propertyName];
        // console.warn("SerializedDataService.fetchRawObjectProperty is not implemented", object, propertyName, iRawData);
        return this.nullPromise;
    }

    _mapObjectPropertyToRawData(object, objectKey, propertyDescriptor, rawData, registerInstance = false) {
                    
        // debugger;
        if(propertyDescriptor.cardinality === 1) {
            let value =  object[objectKey],
                primaryKey;


             if(registerInstance) {
                
                /*
                    Just realized that if value is an instance of DataIdentifier, then value.objectDescriptor is the type
                    of object that instance of DataIdentifier identifies, and not DataIdentifier's ObjectDescriptor,
                    which breaks the interface: we need to rename DataIdentifier.objectDescriptor to something else...
                */
                //this.registerDiscoveredInstanceForType(value, value.objectDescriptor);
                //propertyDescriptor.valueDescriptor is a promise, propertyDescriptor._valueDescriptorReference is the resolved value
                this.registerDiscoveredInstanceForType(value, propertyDescriptor._valueDescriptorReference);
             }   
            /*
                Now that dataIdentifier is behind a trigger, it's stored as _dataIdentifier,
                so if (value?.hasOwnProperty("dataIdentifier"))  fails
            */
            //if (value?.hasOwnProperty("dataIdentifier")) {
            if (value?.dataIdentifier) {
                rawData[propertyDescriptor.name] = object[objectKey].dataIdentifier && object[objectKey].dataIdentifier.primaryKey;
            } else {
                rawData[objectKey] = object[objectKey];
            }
        } else {
            let value =  object[objectKey],
                oneValue;

            if(value) {
                //iPropertyValues is a collection, so we're going to use .one() to get a sample.
                oneValue = value.one();

                //The collection is empty, we can carry it over
                if(!oneValue) {
                    rawData[objectKey] = value;
                } else if(Array.isArray(value)) {
                    let rawDataValues = [],
                        primaryKey;

                    for(let countI = value.length, i=0; (i < countI); i++) {
                        primaryKey = value[i].dataIdentifier.primaryKey;
                        rawDataValues.push(primaryKey);
                    }

                    rawData[objectKey] = rawDataValues;

                } else if(value instanceof Map) {
                    throw "mapObjectToRawData for a property that is Map needs to be implemented";
                }
            } else {
                rawData[objectKey] = value;
            }
        }
    }


    mapObjectToRawData(object, rawData, context) {
        //Set the primary key:
        let mappingPromises = [];

        this._forEachObjectProperty(object, mappingPromises, (propertyValue, propertyKey, propertyDescriptor, object, mappingPromises) => {
            if (propertyKey === "dataIdentifier") {
                return;
            }
            if (this._isAsync(propertyDescriptor.valueDescriptor)) {
                (mappingPromises || (mappingPromises = [])).push(propertyDescriptor.valueDescriptor.then((propertyDescriptorValueDescriptor) => {
                    try {
                        /*
                            We now detect if the the value of object[propertyKey] is of a type we haven't been configured for
                            In which case, we collect those instances by their type so we can deal with them the same way
                            as those we loaded from the given .mjson files
                        */
                        if(object[propertyKey] && propertyDescriptorValueDescriptor && !this.handlesType(propertyDescriptorValueDescriptor)) {
                            this.types.push(propertyDescriptorValueDescriptor);
                            this._populateTypeToSubtypesMapForType(propertyDescriptorValueDescriptor);

                            this.mainService._registerChildServiceForType(this, propertyDescriptorValueDescriptor);
                            this._mapObjectPropertyToRawData(object, propertyKey, propertyDescriptor, rawData, true/*registerInstance*/);
                        } else {
                            this._mapObjectPropertyToRawData(object, propertyKey, propertyDescriptor, rawData);
                        }

                    } catch (e) {
                        console.error("SerializedDataService.mapObjectToRawData Error", object, propertyDescriptor, e);
                    }
                    
                }).catch(function (e) {
                    console.error(e);
                }));
            } else if (propertyDescriptor.valueDescriptor) {
                this._mapObjectPropertyToRawData(object, propertyKey, propertyDescriptor, rawData);
            } else {
                rawData[propertyDescriptor.name] = propertyValue;
            }
        });

        if (mappingPromises && mappingPromises.length) {
            return Promise.all(mappingPromises).then(() => {
                object;
                return rawData;
            });
        }
        return Promise.resolve(rawData);
    }

    _isAsync(object) {
        return object && object.then && typeof object.then === "function";
    }

    _forEachObjectProperty(object, mappingPromises, callback) {
        let objectKeys = Object.keys(object),
            objectDescriptor = object.objectDescriptor || object.dataIdentifier.objectDescriptor;
        for(let countI = objectKeys.length, i = 0, iPropertyDescriptor; (i<countI); i++) {
            iPropertyDescriptor = objectDescriptor.propertyDescriptorNamed(objectKeys[i]);

            /*
                Now that some serialized properties are handled by Triggers' getters and setters,
                some properties won't be on the object as their public contract, but as a private name 
                under the convention _propertyName.

                The clener alternative would be to loop on all propertyDescriptors, and lookup the value for the public contract,
                but that means looping through all the propertyDescriptors without knowing what was set on the object.

                Now, there should be a better way: recording via the deserialization the list of properties set there
                which would be the ones we should loop on and not have any issue at all, assuming only public variables
                are serialized
            */
            if(!iPropertyDescriptor && objectKeys[i].startsWith("_")) {
                iPropertyDescriptor = objectDescriptor.propertyDescriptorNamed(objectKeys[i].stringByRemovingPrefix("_"));
            }
            if(iPropertyDescriptor) {
                callback(object[objectKeys[i]], objectKeys[i], iPropertyDescriptor, object, mappingPromises);
            }
        }
    }

    _dataIdentifierForObject(object) {
        let pk;
        if (object.dataIdentifier) {
            if(!object.dataIdentifier.dataService) {
                object.dataIdentifier.dataService = this;
                object.dataIdentifier.isFromSerialization = true;
                this.registerDataIdentifierForTypePrimaryKey(object.dataIdentifier, object.objectDescriptor, object.dataIdentifier.primaryKey);
                this.mainService.registerUniqueObjectWithDataIdentifier(object, object.dataIdentifier);
                this.mainService.recordDataIdentifierForObject(object.dataIdentifier, object);
            }
            pk = object.dataIdentifier.primaryKey;
        } else {
            pk = object.identifier;
        }
        return this.dataIdentifierForTypePrimaryKey(object.objectDescriptor, pk);
    }

    get connection() {
        return undefined;
    }

    get _snapshotToDataIdentifier() {
        return this.__snapshotToDataIdentifier || (this.__snapshotToDataIdentifier = new Map());
    }

    recordSnapshot(dataIdentifier, snapshot) {
        super.recordSnapshot(dataIdentifier, snapshot)
        this._snapshotToDataIdentifier.set(snapshot, dataIdentifier);
    }

    _rawDataForObject(object, context) {
        //We need to include it in the results, as rawData. So now we check of if have a rawData for it already
        let iDataInstanceIdentifier = this._dataIdentifierForObject(object),
            iRawData = this.snapshotForDataIdentifier(iDataInstanceIdentifier);

        if(!iRawData) {
            iRawData = {};
            this.recordSnapshot(iDataInstanceIdentifier, iRawData);
            return this.mapObjectToRawData(object, iRawData, context)
            .then((rawData) => {
                object.originDataSnapshot = rawData;
                this.mapObjectTypeToRawData(object, rawData, context);
                return rawData;
            }).then((rawData) => {
                this.recordSnapshot(iDataInstanceIdentifier, rawData);
                return rawData;
            }).catch((e) => {
                console.error(e);
            })
        } else {
            if (!object.originDataSnapshot) {
                object.originDataSnapshot = iRawData;
            }
            //Not ideal to recrete a promise here...
            return Promise.resolve(iRawData);
        }

    }
    
    mapObjectTypeToRawData (object, rawData, context) {
        let mapping = this.mappingForObject(object);
        
        if (mapping && mapping.mapObjectTypeToRawData) {
            return mapping.mapObjectTypeToRawData(object, rawData, context);
        }

        if(this.needsRawDataTypeIdentificationCriteria) {
            let criteria = this.rawDataTypeIdentificationCriteriaForType(object.objectDescriptor);
            assign(rawData, criteria.expression, true, criteria.parameters);
        }
    }
    
    /**
     * A timeout (in ms) that will be used to cancel a fetch for an object For a DataIdentifier.
     * Based on this.mainService.fetchDataTimeout to make sure it's less than it
     * Try 50%
     * @property {Number}
     */
    get fetchDataTimeout() {
        return this._fetchDataTimeout ?? (this._fetchDataTimeout = (this.mainService.fetchDataTimeout > 0) 
                ? (this.mainService.fetchDataTimeout * 50 / 100)
                : this.defaultFetchDataTimeout)
    }

    _objectPromiseForDataIdentifier(aDataIdentifier, mainService, dataOperation) {
        let iObjectValue = mainService.objectForDataIdentifier(aDataIdentifier);

        if(!iObjectValue) {
            
            let criteria = new Criteria().initWithExpression("dataIdentifier == $", aDataIdentifier),
                iObjectValueQuery = DataQuery.withTypeAndCriteria(aDataIdentifier.objectDescriptor, criteria);


            if (dataOperation) {
                iObjectValueQuery.hints = {referrerOperation: dataOperation};
            }

            /*
                mainService.fetchData() internally does use a timeout() as well, 
                and now if mainService.fetchData() times out before we do, the data
                will never make it back because mapping is depth first...
                
            */
           let fetchDataStream = mainService.fetchData(iObjectValueQuery);

            if(!isNaN(this.fetchDataTimeout)) {

                return fetchDataStream.timeout(this.fetchDataTimeout)
                    .then((fetchDataResult) => {
                        return fetchDataResult[0] || null;
                    })
                    .catch((e) => {
                        console.error("Serialized DataService failed to fetch object for "+aDataIdentifier.url, e);
                        return null;
                    });
            } else {
                return fetchDataStream.then((fetchDataResult) => {
                        return fetchDataResult[0] || null;
                    });
            }

            
        } else {
            return Promise.resolve(iObjectValue);
        }

    }



    _objectsPromisesForDataIdentifiers(dataIdentifiers, objectDescriptor, mainService, dataOperation) {
        let indices = new Map(), values, criteria, i, n, iObjectValue;

        //Loop identifiers. If we already have an object for it, grab it. If we don't, 
        //create a criteria so we can fetch that object.
        for (i = 0, n = dataIdentifiers.length; i < n; i++) {
            iObjectValue = mainService.objectForDataIdentifier(dataIdentifiers[i]);
            indices.set(dataIdentifiers[i], i);
            if (iObjectValue) {
                if (!values) {
                    values = [];
                }
                values.push(iObjectValue);
            } else {
                if (!criteria) {
                    criteria = [];
                }
                criteria.push(this._criteriaForDataIdentifier(dataIdentifiers[i]));
            }
        }
        

        if (criteria) {

            //If single criteria, no need to concatenate.
            if (criteria.length === 1) {
                criteria = criteria[0];
            } else {
                //Concatenate criteria to produce "dataIdentifier == $p1 || datIdentifier == p$ || ......."
                criteria = Criteria.or(criteria);
            }
            let iObjectValueQuery = DataQuery.withTypeAndCriteria(objectDescriptor, criteria);


            if (dataOperation) {
                iObjectValueQuery.hints = {referrerOperation: dataOperation};
            }

            return mainService.fetchData(iObjectValueQuery).then((results) => {
                
                // If you have mixed local + fetched results, combine them in the order
                // they were asked for in the criteria
                if (values) {
                    let ordered = [], i, n;
                    ordered.length = results.length + values.length;
                    for (i = 0, n = results.length; i < n; i++) {
                        ordered[indices.get(results[i].dataIdentifier)] = results[i];
                    }
                    for (i = 0, n = values.length; i < n; i++) {
                        ordered[indices.get(values[i].dataIdentifier)] = values[i];
                    }
                    return ordered;
                } else {
                    return results;
                }
            }).catch((e) => {
                console.error("Serialized DataService failed to fetch objects", e);
                return null;
            })
        } else if (values) {
            return Promise.resolve(values);
        } else {
            return this.nullPromise;
        }
    }

    _criteriaForDataIdentifier(dataIdentifier) {
        return new Criteria().initWithExpression("dataIdentifier == $", dataIdentifier);
    }

    /* adds a promise resolving to the value to mappingPromises passed in*/
    _mapRawDataPropertyToObject (record, property, object, mappingPromises, mainService, context) {
        let objectDescriptor = object.objectDescriptor,
            iPropertyDescriptor = objectDescriptor.propertyDescriptorNamed(property);

        if(iPropertyDescriptor) {
            // debugger;
            /*
                We need to decide wether we store the value - object[property]
                or if that value has an idententifier if it's an
            */
            if(iPropertyDescriptor.valueDescriptor) {
                if (this._isAsync(iPropertyDescriptor.valueDescriptor)) {
                    // if(object.objectDescriptor.name === 'RespondentQuestionnaire') {
                    //  console.debug("Will map " + object.objectDescriptor.name + " "+record.identifier+" "+property);
                    //}
                    mappingPromises.push(iPropertyDescriptor.valueDescriptor.then((valueDescriptor) => {
                        let mapResult = this.__mapRawDataPropertyToObject(record, property, valueDescriptor, object, mainService, context)
                        
                        if(this._isAsync(mapResult)) {
                            mapResult = mapResult.then((value) => {
                                //if(object.objectDescriptor.name === 'RespondentQuestionnaire') {
                                //    console.debug("Did map  " + object.objectDescriptor.name + "  "+record.identifier+" "+property+" to: ", object[property]);
                                //}
                                return value;
                            });

                            return mapResult
                        } else {
                            //if(object.objectDescriptor.name === 'RespondentQuestionnaire') {
                            //    console.debug("Did map  " + object.objectDescriptor.name + "  "+record.identifier+" "+property+" to: ", object[property]);
                            //}
                            return mapResult;
                        }
                        
                    }));
                } else {
                    return this.__mapRawDataPropertyToObject(record, property, iPropertyDescriptor.valueDescriptor, object, mainService, context);
                }

            } else {
                //We can for shure move the data as-is
                object[property] = record[property];
            }
        }
    }

    __mapRawDataPropertyToObject (record, property, valueDescriptor, object, mainService, context) {
        let objectDescriptor = object.objectDescriptor,
            iPropertyDescriptor = objectDescriptor.propertyDescriptorNamed(property),
            dataOperation = context instanceof DataOperation ? context : null;

        if(iPropertyDescriptor.cardinality === 1) {
            let iPropertyValue = record[property];
            if(typeof iPropertyValue === "string" /* would sure be handy to actually have a uuid tye right now...*/) {
                if (this._isAsync(iPropertyDescriptor.valueDescriptor)) {
                    return iPropertyDescriptor.valueDescriptor.then((valueDescriptor) => {
                        let aDataIdentifier = this.dataIdentifierForTypePrimaryKey(valueDescriptor, record[property]);
                        return this._objectPromiseForDataIdentifier(aDataIdentifier, mainService, dataOperation)
                            .then((iObjectValue) => {
                                return (object[property] = iObjectValue);
                            })
                    });
                } else {
                    let aDataIdentifier = this.dataIdentifierForTypePrimaryKey(iPropertyDescriptor.valueDescriptor, record[property]);
                    return this._objectPromiseForDataIdentifier(aDataIdentifier, mainService, dataOperation)
                    .then((iObjectValue) => {
                        
                        return (object[property] = iObjectValue);
                    })
                }

            } else {
                return (object[property] = record[property]);
            }
        } else {
            let iPropertyValues =  record[property],
                oneValue;

            if(iPropertyValues) {
                //iPropertyValues is a collection, so we're going to use .one() to get a sample.
                oneValue = iPropertyValues.one();

                //The collection is empty, we can carry it over
                if(!oneValue) {
                    return (object[property] = iPropertyValues);
                } else if(Array.isArray(iPropertyValues)) {
                    let values = [],
                        objectDescriptor = valueDescriptor,
                        dataIdentifiers = [];

                    object[property] = values;


                    for(let countI = iPropertyValues.length, i=0; (i < countI); i++) {

                        dataIdentifiers.push(this.dataIdentifierForTypePrimaryKey(objectDescriptor, iPropertyValues[i]));
                        // dataIdentifiers.push(this.dataIdentifierForTypePrimaryKey(objectDescriptor, iPropertyValues[i]));
                        // aDataIdentifier = this.dataIdentifierForTypePrimaryKey(objectDescriptor, iPropertyValues[i]);

                        // mappingPromises.push(
                        //     this._objectPromiseForDataIdentifier(aDataIdentifier, mainService, dataOperation)
                        // );
                    }
                    // return Promise.all(mappingPromises).then((values) => {
                    return this._objectsPromisesForDataIdentifiers(dataIdentifiers, valueDescriptor, mainService, dataOperation).then((values) => {
                        object[property].splice.apply(object[property], [0, Infinity].concat(values.filter((value) => !!value)));
                        return object[property];
                    });

                } else if(iPropertyValues instanceof Map) {
                    throw "mapObjectToRawData for a property that is Map needs to be implemented";
                }
            } else {
                return (object[property] = iPropertyValues);
            }
        }
    }

    mapRawDataToObject (record, object, context, readExpressions, registerMappedPropertiesAsChanged = false) {
        let mainService = this.mainService,
            recordKeys = Object.keys(record),
            mappingPromises = [];




        for(let countI = recordKeys.length, i = 0; (i<countI); i++) {
            this._mapRawDataPropertyToObject(record, recordKeys[i], object, mappingPromises, mainService, context);
        }

        if(mappingPromises.length) {
            return Promise.all(mappingPromises).then(() => {
                return object;
            });
        } else {
            return Promise.resolve(object)
        }
    }
    /*
        Matches a read of `id` / `identifier` on the evaluated object (not $id, not foo.id)
    */
    _isPrimaryKeyPropertySyntax(syntax) {
        return syntax.type === "property" &&
            syntax.args &&
            syntax.args[0] && syntax.args[0].type === "value" &&
            syntax.args[1] && syntax.args[1].type === "literal" &&
            PRIMARY_KEY_PROPERTY_NAMES.has(syntax.args[1].value);
    }

    /*
        Returns syntax with every id / identifier replaced by `dataIdentifier.primaryKey ?? identifier`,
        or syntax itself if there's nothing to replace. Working on the syntax rather than on the expression
        string makes this independent of how criteria were combined and their parameters aliased,
        e.g. RawDataService's combined "id == $p1 || id == $p2".
    */
    _syntaxByMappingPrimaryKeyProperties(syntax) {
        if (!syntax || typeof syntax !== "object") {
            return syntax;
        }
        if (this._isPrimaryKeyPropertySyntax(syntax)) {
            return structuredClone(primaryKeySyntax);
        }
        if (!syntax.args) {
            return syntax;
        }

        let mappedSyntax = null;
        for (let i = 0, n = syntax.args.length; i < n; i++) {
            let iMappedArg = this._syntaxByMappingPrimaryKeyProperties(syntax.args[i]);
            if (iMappedArg !== syntax.args[i]) {
                mappedSyntax = mappedSyntax || Object.assign({}, syntax, {args: syntax.args.slice()});
                mappedSyntax.args[i] = iMappedArg;
            }
        }
        return mappedSyntax || syntax;
    }

    shouldOverrideCriteria(criteria) {
        return !!(criteria && criteria.syntax &&
            this._syntaxByMappingPrimaryKeyProperties(criteria.syntax) !== criteria.syntax);
    }

    get _mappedCriteriaByCriteria() {
        return this.__mappedCriteriaByCriteria || (this.__mappedCriteriaByCriteria = new WeakMap());
    }

    _mapCriteria(criteria) {
        let mappedCriteria = this._mappedCriteriaByCriteria.get(criteria);
        if (mappedCriteria) {
            //The mapping depends only on the syntax, parameters can be swapped on the original
            if (mappedCriteria !== criteria && mappedCriteria.parameters !== criteria.parameters) {
                mappedCriteria.parameters = criteria.parameters;
            }
            return mappedCriteria;
        }

        let mappedSyntax = this._syntaxByMappingPrimaryKeyProperties(criteria.syntax);
        if (mappedSyntax === criteria.syntax) {
            mappedCriteria = criteria;
        } else {
            mappedCriteria = Criteria.withSyntax(mappedSyntax, criteria.parameters);
            mappedCriteria.name = criteria.name;
            if (criteria._scope && criteria._scope.components) {
                mappedCriteria._setScopeComponents(criteria._scope.components);
            }
        }
        this._mappedCriteriaByCriteria.set(criteria, mappedCriteria);
        return mappedCriteria;
    }
    /*
        Snapshots don't carry the primary key, which serialized instances only have as
        dataIdentifier.primaryKey / identifier. So criteria on id / identifier are mapped,
        like in _handleReadOperation(). As the mapped criteria read dataIdentifier,
        RawDataService evaluates them on the data object.
    */
    _combinedReadValueSatisfiesCriteria(value, snapshot, criteria) {
        return super._combinedReadValueSatisfiesCriteria(value, snapshot, this._mapCriteria(criteria));
    }

    handleReadOperation(readOperation) {
            /*
                RawDataService.handleReadOperation() combines read operations issued within its debounce delay
                for the same type, then hands them over, via the delegate's
                rawDataServiceWillHandleReadOperation(), to our _handleReadOperation()
            */
        return RawDataService.prototype.handleReadOperation.call(this, readOperation);
    }
    _handleReadOperation(readOperation) {
        // TODO: Temporary workaround — until RawDataService can lazily subscribe to incoming
        // data operations, verify here whether this service should handle the operation.

        if (!this.handlesType(readOperation.target)) {
            return;
        }

        //TJ If there is no delegate, callDelegateMethod returns null which throws an error. Do we need a null check or should we ALWAYS have a delegate?
        let delegatePromise = this.callDelegateMethod("rawDataServiceWillHandleReadOperation", this, readOperation) || Promise.resolve(readOperation);
        delegatePromise
        .then((readOperation) => {
            /*
                if readOperation.cancelable is true, then if readOperation.defaultPrevented is true, 
                it means the event is cancelled. Those are DOM terms... isCancelled would be more
                legible than defaultPrevented...
            */
            if(!readOperation.defaultPrevented) {

                let random = Math.random();
                let criteria;

                return this.dataInstancesPromiseForObjectDescriptor(readOperation.target)
                .then((dataInstances) => {
                        criteria = readOperation.criteria;
                            let predicateFunction = criteria?.predicateFunction,
                                parameters;


                        /*
                            TODO: We should be a little smarter and realize that if the criteria can only match one object
                            then we could break out of the loop bellow the moment we have a match

                        */
                        if (criteria && this.shouldOverrideCriteria(criteria)) {
                            criteria = this._mapCriteria(criteria);
                            predicateFunction = criteria?.predicateFunction;
                        } 
                        let rawDataForObjectPromises = [];

                        for(let countI = dataInstances.length, i = 0, iDataInstance; (i < countI); i++) {
                            iDataInstance = dataInstances[i];
                            if(iDataInstance.dataIdentifier && !iDataInstance.dataIdentifier.dataService) {
                                iDataInstance.dataIdentifier.dataService = this;
                            }

                            if(!criteria || (criteria && predicateFunction(iDataInstance))) {
                                rawDataForObjectPromises.push(
                                    this._rawDataForObject(iDataInstance, readOperation)
                                    .then((iDataInstanceRawData) => {
                                        return iDataInstanceRawData;
                                    })
                                );
                            }
                        }

                        if(rawDataForObjectPromises.length) {
                            return Promise.all(rawDataForObjectPromises);
                        } else {
                            return Promise.resolve(rawDataForObjectPromises);
                        }
                })
                .then((filteredRawData) => {
                    if (!readOperation.data.readExpressions) {
                        return filteredRawData
                    }
                    return filteredRawData.length ? this._valueForRawDataAndReadExpression(readOperation.target, filteredRawData[0], readOperation.data.readExpressions[0]) : filteredRawData;
                }).then((filteredRawData) => {
                    //Filter is a problem here, it can introduce undefined/null values, plus create a new array, which isn't ideal
                    filteredRawData = filteredRawData && Array.isArray(filteredRawData) ? filteredRawData.filter((item) => {
                        return !!item;
                    }) : [filteredRawData];
                    return this._finalizeHandleReadOperation(readOperation, filteredRawData);
                })
                .catch((error) => {
                    console.error("Error loading serialized data:", error);
                    throw error;
                });
            }

            if(this.promisesReadCompletionOperation) {
                return readOperationCompletionPromise;
            }

        });
    }

    _shouldLazilyLoadManagedObjects = true;

    _valueForRawDataAndReadExpression(objectDescriptor, rawData, readExpression) {
        var propertyDescriptor = objectDescriptor.propertyDescriptorForName(readExpression),
            valueDescriptor = propertyDescriptor.valueDescriptor;

        if (this._isAsync(valueDescriptor)) {
            return valueDescriptor.then((relObjectDescriptor) => {
                let value = rawData[propertyDescriptor.name],
                    dataIdentifer, snapshot;

                if (!this.handlesType(relObjectDescriptor)) {
                    //Needs to be implemented
                    console.error(`SerializedDataService cannot resolve relationship for object that is not also managed by the serializedDataService - ${objectDescriptor.name} -> ${relObjectDescriptor.name}`)
                    return null;
                }

                if (!this._shouldLazilyLoadManagedObjects) {
                    if (Array.isArray(value)) {
                        //Filter is a problem here, it can introduce undefined/null values, plus create a new array, which isn't ideal
                        value = value.map((item) => {
                            dataIdentifer = this.dataIdentifierForTypePrimaryKey(relObjectDescriptor, item);
                            snapshot = this.snapshotForDataIdentifier(dataIdentifer);
                            return snapshot;
                        }).filter((item) => {
                            return !!item;
                        });
                    } else {
                        dataIdentifer = this.dataIdentifierForTypePrimaryKey(relObjectDescriptor, value);
                        value = this.snapshotForDataIdentifier(dataIdentifer);
                    }
                    return value;
                } else {
                    return this._readObjectsWithType(relObjectDescriptor).then((instances) => {
                        //Filter is a problem here, it can introduce undefined/null values, plus create a new array, which isn't ideal
                        if (Array.isArray(value)) {
                            value = value.map((item) => {
                                dataIdentifer = this.dataIdentifierForTypePrimaryKey(relObjectDescriptor, item);
                                snapshot = this.snapshotForDataIdentifier(dataIdentifer);
                                return snapshot;
                            }).filter((item) => {
                                return !!item;
                            });
                        } else {
                            dataIdentifer = this.dataIdentifierForTypePrimaryKey(relObjectDescriptor, value);
                            value = this.snapshotForDataIdentifier(dataIdentifer);
                        }
                        return value;
                    });
                }
                
            });
        }

    }

    _readObjectsWithType (type) {
        return this.dataInstancesPromiseForObjectDescriptor(type).then((instances) => {
            return Promise.all(instances.map((instance) => {
                return this._rawDataForObject(instance)
                                    .then((iDataInstanceRawData) => {
                                        return iDataInstanceRawData;
                                    })
            }));
        });
    }


    _finalizeHandleReadOperation(readOperation, rawData, readOperationCompletionPromiseResolve) {
        let readOperationTarget = readOperation.target,
            readExpressions = readOperation.data && readOperation.data.readExpressions,
            responseOperationTarget;


        /*
            FIX ME: we end up here with rawData === [undefined] or [null], none of it is a valid response for a readCompletedOperation's data
            This is caused by preceding code that puts promises in an array that resolves to undefined or null. It needs to be refactor not happen 
            in the first place so we don't have to sanitize here, which is wastefull
        */
        for(let i=0, countI=rawData.length; (i<countI); i++) {
            if(rawData[i] === undefined || rawData[i] === null) {
                rawData.splice(i,1);
            }
        }

        if (readExpressions) {
            for (let iPropertyName of readOperation.data.readExpressions) {
                let propertyDescriptor = readOperationTarget.propertyDescriptorNamed(iPropertyName);
                /* 
                    shortcut: propertyDescriptor.valueDescriptor returns a promise, 
                    whose resolved value is set to _valueDescriptorReference
                */
                if(propertyDescriptor.valueDescriptor && propertyDescriptor._valueDescriptorReference) {
                    responseOperationTarget = propertyDescriptor._valueDescriptorReference;
                } else {
                    responseOperationTarget = readOperationTarget;
                }

                // if(supportedProperties.has(iPropertyName)) {
                //     let methodName = `handle${iPropertyName.toCapitalized()}ReadOperation`;
                //     return this[methodName]?.(readOperation)
                // } else {
                //     rawDataArray = null;
                    let responseOperation = this.responseOperationForReadOperation(this.relevantOperationForResponse(readOperation), null, rawData, /*isNotLast*/false,/*responseOperationTarget*/responseOperationTarget  );
                    responseOperationTarget.dispatchEvent(responseOperation);             
                // }
            }  
        } else {
            let responseOperation = this.responseOperationForReadOperation(
                this.relevantOperationForResponse(readOperation),
                null,
                rawData
            );
            responseOperation.target.dispatchEvent(responseOperation);

            // Resolve once dispatchEvent() is completed, including any pending progagationPromise.
            responseOperation.propagationPromise.then(() => {
                readOperationCompletionPromiseResolve?.(responseOperation);
            });
        }



    }

    static {
        RawDataService.defineProperties(SerializedDataService.prototype, {

            _defaultDataModuleId: {
                value: "./data.mjson",
            },

            moduleId: {
                value: undefined,
            },

            deserializeSelf: {
                value: function (deserializer) {
                    RawDataService.prototype.deserializeSelf.call(this, deserializer);

                    let value = deserializer.getProperty("instances");

                    if (value) {
                        this._mapDataModuleIds(value);
                    }
                },
            },

            _mapDataModuleIds: {
                value: function (instances) {
                    instances.forEach((item) => {
                        if (!item.type || !item.moduleId) {
                            console.warn("type and moduleId are required to register data in SerializedDataService");
                            return;
                        }

                        if (!this.handlesType(item.type)) {
                            console.warn(`type ${item.type.name} is not handled by this SerializedDataService`);
                        }

                        this.registerTypeForInstancesLocation(item.type, item.moduleId);
                    });
                },
            },
        });
    }
};
