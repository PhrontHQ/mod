/**
 * @module "mod/ui/repetition.mod"
 */
var Montage = require("../../core/core").Montage;
var Component = require("../component").Component;
var RangeController = require("../../core/range-controller").RangeController;
var Promise = require("../../core/promise").Promise;
var PressComposer = require("../../composer/press-composer").PressComposer;

var Map = require("core/collections/map");
var Set = require("core/collections/set");
var PropertyChanges = require("core/collections/listen/property-changes");

var logger = require("../../core/logger").logger("repetition").color.magenta();

var TIMEOUT_BEFORE_ITERATION_BECOME_ACTIVE = 60;

/**
 * A reusable view-model for each iteration of a repetition.  Each iteration
 * corresponds to a value from the {@link Repetition#contentController}.
 * When an iteration is drawn, it is tied to the corresponding controller-model
 * that carries which object the iteration is coupled to, and whether it is
 * selected.
 *
 * @class Iteration
 * @extends Montage
 */
var Iteration = (exports.Iteration = Montage.specialize(
    /** @lends Iteration.prototype # */ {
        /**
         * The parent repetition component.
         * @private
         */
        repetition: { value: null },

        /**
         * The repetition gets iterations from its `contentController`.  The
         * controller is responsible for tracking which iterations are drawn and
         * which are selected.  The iteration view-model is attached to the
         * controller view-model by this property. The `selected` and `object`
         * properties are bound to the eponymous properties of the iteration
         * controller.
         * @private
         */
        controller: { value: null },

        /**
         * The corresponding content for this iteration.
         * @type {Object}
         */

        _object: {
            value: null,
        },

        object: {
            get: function () {
                return this._object;
            },
            set: function (value) {
                if (this._object !== value) {
                    var selected;

                    this.dispatchBeforeOwnPropertyChange("object", this._object);

                    this._object = value;
                    selected = this.repetition.contentController.selection.indexOf(value) !== -1;
                    if (this._selected !== selected) {
                        this.selected = selected;
                    }

                    this.dispatchOwnPropertyChange("object", value);
                }
            },
        },

        /**
         * A `DocumentFragment`, donated by the repetition's `_iterationTemplate`
         * n&eacute;e `innerTemplate` which contains the elements that the
         * iteration owns when they are not on the document between the top and
         * bottom boundaries.
         * @private
         */
        _fragment: { value: null },

        /**
         * @private
         */
        __childComponents: { value: null },
        _childComponents: {
            get: function () {
                return this.__childComponents;
            },
            set: function (value) {
                if (this.__childComponents !== value) {
                    this.dispatchBeforeOwnPropertyChange("_childComponents", this.__childComponents);
                    this.__childComponents = value;
                    this.dispatchOwnPropertyChange("_childComponents", value);
                }
            },
        },

        /**
         * The position of this iteration within the content controller, and within
         * the document immediately after the repetition has drawn.
         * @type {number}
         */
        _index: { value: null },
        index: {
            get: function () {
                return this._index;
            },
            set: function (value) {
                if (this._index !== value) {
                    this.dispatchBeforeOwnPropertyChange("index", this._index);
                    this._index = value;
                    this.dispatchOwnPropertyChange("index", value);
                }
            },
        },

        /**
         * The position of this iteration on the document last time it was drawn,
         * and its position within the `repetition.drawnIterations`.
         * @private
         */
        _drawnIndex: { value: null },

        /**
         * Whether this iteration should be highlighted.  It might be highlighted
         * because the user is touching it, or because it is under some other user
         * cursor as in an autocomplete popdown where the arrow keys manipulate the
         * active iteration.
         * @type {boolean}
         */
        _active: {
            value: false,
        },

        active: {
            set: function (active) {
                active = !!active;

                if (this.active !== active) {
                    this._active = active;

                    if (this.repetition) {
                        if (active) {
                            this.repetition.activeIterations.add(this);
                        } else {
                            this.repetition.activeIterations.delete(this);
                        }

                        this._updateRepetitionDirtyClassIteration();
                    }
                }
            },
            get: function () {
                return this._active;
            },
        },

        /**
         * A flag that indicates that the "no-transition" CSS class should be added
         * to every element in the iteration in the next draw, and promptly removed
         * the draw thereafter.
         * @private
         */
        __noTransition: { value: null },
        _noTransition: {
            get: function () {
                return this.__noTransition;
            },
            set: function (value) {
                if (this.__noTransition !== value) {
                    this.dispatchBeforeOwnPropertyChange("_noTransition", this.__noTransition);
                    this.__noTransition = value;
                    this.dispatchOwnPropertyChange("_noTransition", value);
                }
            },
        },

        /**
         * The document part created by instantiating the iteration template.
         */
        _templateDocumentPart: { value: null },

        /**
         * Set when the contents of the iteration no longer match their template.
         */
        isDirty: { value: false },

        _selected: {
            value: false,
        },

        selected: {
            get: function () {
                return this._selected;
            },
            set: function (value) {
                var myObject = this.object,
                    myValue = value;
                value = !!value;
                if (this.object && this.repetition && this.repetition.contentController) {
                    if (value) {
                        this.repetition.contentController.selection.add(this.object);
                    } else {
                        this.repetition.contentController.selection.delete(this.object);
                    }
                }
                //sketched idea to workaround issue Javier found that causes re-entant change
                //in the middle of this and causes unexpected behavior
                //Checking that nothing happened in a re-entrant way
                //if(this.object === myObject) {

                if (this._selected !== value) {
                    this.dispatchBeforeOwnPropertyChange("selected", this._selected);
                    this._selected = value;
                    this._updateRepetitionDirtyClassIteration();
                    this.dispatchOwnPropertyChange("selected", value);
                }
                //}
            },
        },

        /**
         * Creates the initial values of all instance state.
         * @private
         */
        constructor: {
            value: function Iteration() {
                if (logger.isDebug) {
                    logger.debug("Iteration constructor: create iteration %s", Object.hash(this));
                }

                this.repetition = null;
                this.controller = null;
                this.object = null;
                // An iteration can be "on" or "off" the document.  When the
                // iteration is added to a document, the "fragment" is depopulated
                // and placed between "topBoundary" and "bottomBoundary" on the
                // DOM.  The repetition manages the boundary markers around each
                // drawn index.
                this._fragment = null;

                this._childComponents = null;
                // The position that this iteration occupies in the controller.
                // This is updated synchronously in response to changes to
                // repetition.iterations, which are in turn synchronized with
                // controller.iterations.  The drawnIndex tracks the index by the
                // end of the next Repetition.draw.
                this.index = null;
                // The position that this iteration occupies in the repetition.
                // This is updated whenever views are added or removed before it in
                // the sequence, an operation of linear complexity but which is not
                // onerous since there should be a managable, fixed-maximum number
                // of drawn iterations.
                this._drawnIndex = null;

                // Changes to whether a user is touching the iteration are
                // reflected by the "active" CSS class on each element in the
                // iteration.  This gets updated in the draw cycle, in response to
                // operations that handlePropertyChange adds to the repetition draw
                // cycle.
                //Fixme: Need to find the purpose of this property, probably dead code.
                this._noTransition = false;

                // dispatch handlePropertyChange:
                this.addOwnPropertyChangeListener("_noTransition", this);

                this.addPathChangeListener(
                    "index.defined() && _childComponents.defined()",
                    this,
                    "handleComponentModelChange"
                );

                this.cachedFirstElement = null;
            },
        },

        _timeoutBecomeActiveID: {
            value: null,
        },

        _shouldBecomeActive: {
            value: false,
        },

        shouldBecomeActive: {
            set: function (bool) {
                if (this._timeoutBecomeActiveID) {
                    clearTimeout(this._timeoutBecomeActiveID);
                    this._timeoutBecomeActiveID = null;
                }

                if (bool) {
                    var self = this;
                    this._shouldBecomeActive = true;

                    this._timeoutBecomeActiveID = setTimeout(function () {
                        if (self._shouldBecomeActive) {
                            self.active = true;
                        }

                        self._shouldBecomeActive = false;
                    }, TIMEOUT_BEFORE_ITERATION_BECOME_ACTIVE);
                } else {
                    this._shouldBecomeActive = false;
                }
            },
            get: function () {
                return this._shouldBecomeActive;
            },
        },

        /**
         * Associates the iteration instance with a repetition.
         * @private
         */
        initWithRepetition: {
            value: function (repetition) {
                this.repetition = repetition;
                return this;
            },
        },

        /**
         * Disassociates an iteration with its content and prepares it to be
         * recycled on the repetition's list of free iterations.  This function is
         * called by handleOrganizedContentRangeChange when it recycles an
         * iteration.
         * @private
         */
        recycle: {
            value: function () {
                this.index = null;
                this.object = null;
                // Adding the "no-transition" class ensures that the iteration will
                // stop any transitions applied when the iteration was bound to
                // other content.  It has the side-effect of scheduling a draw, and
                // in that draw scheduling another draw to remove the
                // "no-transition" class.
                this._noTransition = true;
            },
        },

        /**
         * Injects this iteration to the document between its top and bottom
         * boundaries.
         * @param {number} index The drawn index at which to place the iteration.
         * @private
         */
        injectIntoDocument: {
            value: function (index) {
                if (this._drawnIndex !== null) {
                    if (logger.isDebug) {
                        logger.debug(
                            "Iteration:%s retracting from index %s and injecting at %s",
                            Object.hash(this),
                            this._drawnIndex,
                            index
                        );
                    }
                    this.retractFromDocument();
                } else {
                    if (logger.isDebug) {
                        logger.debug("Iteration:%s injecting at index %s", Object.hash(this), index);
                    }
                }

                var self = this;
                var repetition = this.repetition;
                var element = repetition.element;
                var boundaries = repetition._boundaries;

                // Add a new top boundary before the next iteration
                var topBoundary = element.ownerDocument.createTextNode("");
                var bottomBoundary = boundaries[index]; // previous
                boundaries.splice(index, 0, topBoundary);
                element.insertBefore(topBoundary, bottomBoundary);

                // Inject the elements into the document
                element.insertBefore(this._fragment, bottomBoundary);

                repetition._drawnIterations.splice(index, 0, this);
                repetition._updateDrawnIndexes(index);
                repetition._addDirtyClassListIteration(this);

                if (this._elementsWillBeAddedToMap) {
                    return;
                }

                // Once the child components have drawn once, and thus created all
                // their elements, we can add them to the _iterationForElement map
                var childComponentsLeftToDraw = this._childComponents.length;

                var firstDraw = function (event) {
                    if (event.target === event.currentTarget) {
                        event.target.removeEventListener("firstDraw", firstDraw, false);
                        childComponentsLeftToDraw--;
                        if (!childComponentsLeftToDraw) {
                            self.forEachElement(function (element) {
                                repetition._iterationForElement.set(element, this);
                            }, self);
                        }
                    }
                };

                // notify the components to wake up and smell the document
                if (this._childComponents.length > 0) {
                    for (var i = 0; i < this._childComponents.length; i++) {
                        var childComponent = this._childComponents[i];
                        childComponent.addEventListener("firstDraw", firstDraw, false);
                        childComponent.needsDraw = true;
                        if (childComponent._completedFirstDraw === true) {
                            throw Error(
                                "Repetiton:%s child component %O has already drawn.",
                                Object.hash(this),
                                childComponent
                            );
                        }
                    }
                } else {
                    this.forEachElement(function (element) {
                        repetition._iterationForElement.set(element, this);
                    }, self);
                }
                this._elementsWillBeAddedToMap = true;
            },
        },

        _elementsWillBeAddedToMap: {
            value: false,
        },

        /**
         * Retracts an iteration from the document, scooping its child nodes into
         * its DOMFragment.
         * @private
         */
        retractFromDocument: {
            value: function () {
                if (logger.isDebug) {
                    logger.debug(
                        "Iteration:%s retractFromDocument drawnIndex: %s",
                        Object.hash(this),
                        this._drawnIndex
                    );
                }
                var index = this._drawnIndex;
                var repetition = this.repetition;
                var element = repetition.element;
                var topBoundary = repetition._boundaries[index];
                var bottomBoundary = repetition._boundaries[index + 1];

                // Remove the elements between the boundaries.  Also remove the top
                // boundary and adjust the boundaries array accordingly so future
                // injections and retractions can find their corresponding
                // boundaries.
                // Benoit: Todo: see if we csan leverage Range operations instead
                repetition._boundaries.splice(index, 1);
                var fragment = this._fragment;
                var child = topBoundary.nextSibling;
                while (child !== bottomBoundary) {
                    var next = child.nextSibling;
                    element.removeChild(child);
                    fragment.appendChild(child);
                    child = next;
                }
                element.removeChild(topBoundary);

                this._drawnIndex = null;
                repetition._drawnIterations.splice(index, 1);
                repetition._updateDrawnIndexes(index);
            },
        },

        /**
         * This is a method that responds to changes (and the initial value of) the
         * FRB expression `index.defined() && _childComponents.defined()`.
         * @private
         */
        handleComponentModelChange: {
            value: function (onComponentModel) {
                var childComponents = this._childComponents,
                    repetition = this.repetition,
                    i,
                    length;

                if (onComponentModel) {
                    for (i = 0, length = childComponents.length; i < length; i++) {
                        repetition.addChildComponent(childComponents[i]);
                    }
                    // the second condition protects against removing before adding in
                    // the initial state.
                } else if (this._childComponents) {
                    for (i = 0, length = childComponents.length; i < length; i++) {
                        repetition.removeChildComponent(childComponents[i]);
                    }
                }
            },
        },

        /**
         * Dispatched by the "active" and "selected" property change listeners to
         * notify the repetition that these iterations need to have their CSS class
         * lists updated.
         * @private
         */
        _updateRepetitionDirtyClassIteration: {
            value: function () {
                if (!this.repetition) {
                    return;
                }
                this.repetition._addDirtyClassListIteration(this);
                this.repetition.needsDraw = true;
            },
        },

        /**
         * A utility method for applying changes to every element in this iteration
         * if it is on the document.  This may be safely called on a retracted
         * iteration with no effect.
         *
         * Callbacks receive 3 arguments:
         *  - dom element
         *  - index of dom element
         *  - iteration obect
         *
         * @private
         */
        forEachElement: {
            value: function (callback, thisp) {
                var repetition = this.repetition;
                var index = this._drawnIndex;
                // Short-circuit if the iteration is not on the document.
                if (index === null || index === undefined) {
                    return;
                }

                for (
                    var child = repetition._boundaries[index];
                    child !== repetition._boundaries[index + 1];
                    child = child.nextSibling
                ) {
                    if (child.nodeType === 1) {
                        // tags
                        callback.call(thisp, child, index, this);
                    }
                }
            },
        },

        /**
         * The first tag node inside this iteration.  This is an accessor.  The
         * accessor function searches for the first element every time
         * it is accessed, to protect against changes to the structure within
         * the iteration.
         *
         * The accessor stores its result in `cachedFirstElement`.  If you are
         * certain that the internal structure of the repetition is consistent and
         * have accessed `firstElement` at least once before, you can take
         * advantage of quick access to `cachedFirstElement`.
         * @private
         */
        firstElement: {
            get: function () {
                var repetition = this.repetition;
                var index = this._drawnIndex;

                // Short-circuit if the iteration is not on the document.
                if (index === null || index === undefined) {
                    return;
                }

                for (
                    var child = repetition._boundaries[index];
                    child !== repetition._boundaries[index + 1];
                    child = child.nextSibling
                ) {
                    if (child.nodeType === 1) {
                        // tags
                        this.cachedFirstElement = child;
                        return child;
                    }
                }
            },
        },

        isComponentTreeLoaded: {
            value: function () {
                return this._fragment !== null;
            },
        },

        /**
         * The most recent result of the `firstElement` accessor, useful for speed
         * if you know that the internal structure of the iteration is static.
         * @private
         */
        cachedFirstElement: {
            value: null,
        },

        /**
         * As dispatching has been implemented in key  setters, limit use of default method
         * for corresponding keys.
         * @private
         */
        _superMakePropertyObservable: {
            value: PropertyChanges.prototype.makePropertyObservable,
        },
        makePropertyObservable: {
            value: function (key) {
                if (
                    key !== "object" &&
                    key !== "_childComponents" &&
                    key !== "index" &&
                    key !== "_noTransition" &&
                    key !== "selected"
                ) {
                    this._superMakePropertyObservable(key);
                }
            },
        },
    }
));

Iteration.prototype.handlePropertyChange = Iteration.prototype._updateRepetitionDirtyClassIteration;

// Here it is, what we have all been waiting for, the prototype of the hour.
// Give it up for the Repetition...

/**
 * @class Repetition
 * @classdesc A component that repeats its inner template for each value in
 * @desc
 * A component that manages copies of its inner template for each value in its
 * content.  The content is managed by a controller.  The repetition will
 * create a {@link RangeController} for the content if you provide a
 * [content]{@link Repetition#content} property instead of a
 * [contentController]{@link Repetition#contentController}.
 *
 * Ensures that the document contains iterations in the same order as provided
 * by the content controller.
 *
 * The repetition strives to avoid moving iterations on, off, or around on the
 * document, prefering to inject or retract iterations between ones that remain
 * in their respective order, or even just rebind existing iterations to
 * alternate content instead of injecting and retracting in the same position.
 * some content.
 *
 * @extends Component
 */
exports.Repetition = class Repetition extends Component {
    /**
     * As dispatching has been implemented in key  setters, limit use of default method
     * for corresponding keys.
     * @private
     */
    // _superMakePropertyObservable : {
    //     value: PropertyChanges.prototype.makePropertyObservable
    // },
    makePropertyObservable(key) {
        if (key === "selection") {
            this.isSelectionEnabled = true;
        }
        super.makePropertyObservable(key);
    }

    handleSelectionRangeChange(add, remove) {
        if (this.iterations) {
            var iterationsMap,
                length = this.iterations.length,
                objectIterations,
                object,
                iteration,
                i,
                j;

            if (add.length <= 1 && remove.length <= 1) {
                if (remove.length) {
                    object = remove[0];
                    for (i = 0; i < length; i++) {
                        if (this.iterations[i].object === object) {
                            this.iterations[i].selected = false;
                        }
                    }
                }
                if (add.length) {
                    object = add[0];
                    for (i = 0; i < length; i++) {
                        if (this.iterations[i].object === object) {
                            this.iterations[i].selected = true;
                        }
                    }
                }
            } else {
                iterationsMap = new Map();
                for (i = 0; i < length; i++) {
                    iteration = this.iterations[i];
                    object = iteration.object;
                    if (!(objectIterations = iterationsMap.get(object))) {
                        objectIterations = [];
                        iterationsMap.set(object, objectIterations);
                    }
                    objectIterations.push(iteration);
                }
                for (i = 0; i < remove.length; i++) {
                    if ((objectIterations = iterationsMap.get(remove[i]))) {
                        for (j = 0; j < objectIterations.length; j++) {
                            objectIterations[j].selected = false;
                        }
                    }
                }
                for (i = 0; i < add.length; i++) {
                    if ((objectIterations = iterationsMap.get(add[i]))) {
                        for (j = 0; j < objectIterations.length; j++) {
                            objectIterations[j].selected = true;
                        }
                    }
                }
            }
        }
    }

    handleVisibleIndexesRangeChange(plus, minus, index) {
        var plusContent, i;

        if (this.__controllerOrganizedContent) {
            plusContent = [];
            for (i = 0; i < plus.length; i++) {
                plusContent.push(this.__controllerOrganizedContent[plus[i]]);
            }
            this.organizedContent.swap(index, minus.length, plusContent);
            if (this._isListeningToOrganizedContentChanges) {
                this.handleOrganizedContentRangeChange(plusContent.length, minus.length, index);
                this.needsDraw = true;
            }
        }
    }

    handleControllerOrganizedContentRangeChange(plus, minus, index) {
        if (!this._visibleIndexes) {
            this.organizedContent.swap(index, minus.length, plus);
            if (this._isListeningToOrganizedContentChanges) {
                this.handleOrganizedContentRangeChange(plus.length, minus.length, index);
                this.needsDraw = true;
            }
        } else {
            this._updateOrganizedContent();
        }
    }

    _updateOrganizedContent() {
        var previousLength, i;

        if (this.__controllerOrganizedContent) {
            if (this._visibleIndexes) {
                if (this.organizedContent.length > this._visibleIndexes.length) {
                    this.organizedContent.length = this._visibleIndexes.length;
                    if (this._isListeningToOrganizedContentChanges) {
                        this.handleOrganizedContentRangeChange(
                            0,
                            this.organizedContent.length - this._visibleIndexes.length,
                            this._visibleIndexes.length
                        );
                    }
                }
                previousLength = this.organizedContent.length;
                for (i = 0; i < this._visibleIndexes.length; i++) {
                    if (this.organizedContent[i] !== this.__controllerOrganizedContent[this._visibleIndexes[i]]) {
                        this.organizedContent[i] = this.__controllerOrganizedContent[this._visibleIndexes[i]];
                        if (this._isListeningToOrganizedContentChanges) {
                            this.handleOrganizedContentRangeChange(1, previousLength > i ? 1 : 0, i);
                        }
                    }
                }
                if (this._isListeningToOrganizedContentChanges) {
                    this.needsDraw = true;
                }
            } else {
                previousLength = this.organizedContent.length;
                this.organizedContent.swap(0, previousLength, this.__controllerOrganizedContent);
                if (this._isListeningToOrganizedContentChanges) {
                    this.handleOrganizedContentRangeChange(this.__controllerOrganizedContent.length, previousLength, 0);
                    this.needsDraw = true;
                }
            }
        } else {
            previousLength = this.organizedContent.length;
            this.organizedContent = [];
            if (this._isListeningToOrganizedContentChanges) {
                this.handleOrganizedContentRangeChange(0, previousLength, 0);
                this.needsDraw = true;
            }
        }
    }

    /**
     * @private
     */
    constructor() {
        super();
        // XXX Note: Any property added to initialize in constructor must
        // also be accounted for in _teardownIterationTemplate to reset the
        // repetition.
        this.contentController = null;
        this.organizedContent = [];
        this.defineBinding("_controllerOrganizedContent", {
            "<-": "contentController.organizedContent",
        });
        // Determines whether the repetition listens for mouse and touch
        // events to select iterations, which involves "activating" the
        // iteration when the user touches.
        this.isSelectionEnabled = false;
        this.defineBinding("selection", {
            "<-": "contentController.selection",
        });
        this.defineBinding("selectedIterations", {
            "<-": "iterations.filter{selected}",
        });
        this.defineBinding("selectedIndexes", {
            "<-": "selectedIterations.map{index}",
        });

        // The iteration template:
        // ---

        // The template that gets repeated in the DOM
        this._iterationTemplate = null;

        // This triggers the setup of the iteration template
        this.addPathChangeListener(this._setupRequirements, this, "_handleSetupRequirementsChange");

        // This triggers the teardown of an iteration template.
        this.addPathChangeListener("innerTemplate", this, "_handleInnerTemplateChange");

        this.addPathChangeListener(
            "contentController.allowsMultipleSelection",
            this,
            "_handleContentControllerAllowsMultipleSelectionChange"
        );

        // The state of the DOM:
        // ---

        // The "iterations" array tracks "_controllerIterations"
        // synchronously.  Each iteration corresponds to controlled content
        // at its visible position.  An iteration has an instance of the
        // iteration template / inner template.
        this.iterations = [];
        // The "_drawnIterations" array gets synchronized with
        // "iterations" by applying draw operations when "Repetition.draw"
        // occurs.
        this._drawnIterations = [];
        // Iteration content can be reused.  When an iteration is collected
        // (and when it is initially created), it gets put in the
        // _freeIterations list.
        this._freeIterations = []; // push/pop LIFO
        // We track the direct child nodes of every iteration so we can
        // look up which iteration a mouse or touch event occurs on, for
        // the purpose of selection tracking.
        this._iterationForElement = new Map();

        // This promise synchronizes the creation of new iterations.
        this._iterationCreationPromise = Promise.resolve();

        // Where we want to be after the next draw:
        // ---

        // The _boundaries array contains empty text nodes that serve as the
        // top and bottom boundary of each iteration.  There will always be
        // one more boundary than iteration.
        this._boundaries = [];

        // The plan for the next draw to synchronize _controllerIterations
        // and iterations on the DOM:
        // ---

        this._dirtyClassListIterations = new Set();
        // We can draw when we have created all requested iterations.
        this._requestedIterations = 0;
        this._createdIterations = 0;
        this._canDrawInitialContent = false;
        this._initialContentDrawn = false;

        // Selection gestures
        // ------------------

        this.addOwnPropertyChangeListener("isSelectionEnabled", this);
        // Used by selection tracking (last part of Repetition
        // implementation) to track which selection pointer the repetition
        // is monitoring
        this._selectionPointer = null;
        // This is a list of iterations that are active.  It is maintained
        // entirely by a bidirectional binding to each iteration's "active"
        // property, which in turn manages the "active" class on each
        // element in the iteration in the draw cycle.  Iterations are
        // activated by gestures when selection is enabled, and can also be
        // managed manually for a cursor, as in an autocomplete drop-down.
        // TODO Provide some assurance that the activeIterations will
        // always appear in the same order as they appear in the iterations
        // list.
        this.activeIterations = [];
    }

    /**
     * Update the repetition's `allowsMultipleSelection` property,
     * when the contentController's `allowsMultipleSelection` property changes
     * @private
     */
    _handleContentControllerAllowsMultipleSelectionChange(value) {
        if (this.allowsMultipleSelection !== value) {
            this.allowsMultipleSelection = value;
        }
    }

    /**
     * This is the rising-edge trigger for setting up the iteration template.
     * When the `_setupRequirements` expression becomes true, it is time to set
     * up the iteration template based on the inner template.
     * @private
     */
    _handleSetupRequirementsChange(canSetUp) {
        if (canSetUp) {
            this._setupIterationTemplate();
        }
    }

    /**
     * This is the falling-edge trigger that tears down the iteration template.
     * A new iteration template will be created if or when an inner template
     * is provided and all the requirements are satisfied again.
     * @private
     */
    _handleInnerTemplateChange(innerTemplate) {
        if (this._iterationTemplate) {
            this._teardownIterationTemplate();
        }
        if (innerTemplate && this.valueForExpression(this._setupRequirements)) {
            this._setupIterationTemplate();
        }
    }

    /**
     * Prepares this component and all its children for garbage collection
     * (permanently) or reuse.
     *
     * @param permanently whether to cancel bindings on this component
     * and all of its descendants in the component tree.
     * @private
     */
    cleanupDeletedComponentTree(permanently) {
        // Don't set innerTemplate directly because the listener system
        // will get it and that will make the repetition to create it all
        // over again if it happens to be null for some reason.
        var previousIterationTemplate = this._innerTemplate;
        this._innerTemplate = null;
        if (previousIterationTemplate) {
            this._teardownIterationTemplate();
        }
        if (permanently) {
            this.cancelBindings();
        }
    }

    addChildComponent(childComponent) {
        /*
            This should be the case where a template component is re-assigned to us, like in a flow or any component that wrap has a repetiton in it's template with template arguments passed from the outside.

            component.addChildComponent() sets _detachedParentComponent to null, so we need to check before calling super.
        */
        if (childComponent._detachedParentComponent) {
            childComponent.needsDraw = false;
        }
        super.addChildComponent(childComponent);
    }

    /**
     * Called by Component to build the component tree.
     * @private
     */
    expandComponent() {
        // Setting this property to true *causes* _setupIterationTemplate
        // to be run through the handleSetupRequirementsChange listener,
        // and as it runs synchronously, guarantees that the template will
        // be expanded before the next line.
        this._isComponentExpanded = true;
        // TODO should this ever become false?
        return Promise.resolve();
    }

    _buildIterationTemplate() {
        var iterationTemplate;
        var serialization;
        var serializationObject;
        var label;

        // We need to clone the innerTemplate because this repetition
        // might be used in different contexts and with different template
        // arguments making it having diferent external objects in its
        // instances.
        iterationTemplate = this.innerTemplate.clone();
        serialization = iterationTemplate.getSerialization();
        serializationObject = serialization.getSerializationObject();
        label = Montage.getInfoForObject(this).label;

        this._iterationLabel = label + ":iteration";
        serializationObject[this._iterationLabel] = {};
        iterationTemplate.setObjects(serializationObject);

        if (this.innerTemplate.hasParameters()) {
            this._expandIterationTemplateParameters(iterationTemplate);
        }

        //jshint -W106
        if (window._montage_le_flag) {
            iterationTemplate.refresher = this;
            this._leTagIterationTemplate(iterationTemplate);
        }
        //jshint +W106

        return iterationTemplate;
    }

    _rebuildIterationTemplate() {
        var iterationTemplate = this._iterationTemplate,
            newIterationTemplate,
            iterations = this.iterations;

        this._purgeFreeIterations();
        for (var i = 0, iteration; (iteration = iterations[i]); i++) {
            iteration.isDirty = true;
        }

        this._innerTemplate = null;
        newIterationTemplate = this._buildIterationTemplate();
        iterationTemplate.replaceContentsWithTemplate(newIterationTemplate);
    }

    refreshTemplate() {
        this._rebuildIterationTemplate();
    }

    /**
     * When `_setupRequirements` have all been met, this method produces an
     * iteration template using the `innerTemplate` that has been given to this
     * repetition.  It also deletes any *initial* child components and starts
     * watching for changes to the organized content.  Watching for organized
     * content changes would cause errors if it were not possible to
     * instantiate iterations.  In symmetry, `_teardownIterationTemplate`
     * pauses watching the organized content.
     * @private
     */
    _setupIterationTemplate() {
        this._iterationTemplate = this._buildIterationTemplate();
        // Erase the initial child component trees. The initial document
        // children will be purged on first draw.  We use the innerTemplate
        // as the iteration template and replicate it for each iteration
        // instead of using the initial DOM and components.
        var childComponents = this.childComponents,
            childComponent,
            index = childComponents.length - 1;

        // pop() each component instead of shift() to avoid bubbling the
        // indexes of each child component on every iteration.
        while ((childComponent = childComponents[index--])) {
            childComponent.detachFromParentComponent();
            childComponent.needsDraw = false;
            childComponent.cleanupDeletedComponentTree(true); // cancel bindings, permanent
        }

        // Begin tracking the controller organizedContent.  We manually
        // dispatch a range change to track all the iterations that have
        // come and gone while we were not watching.
        this.handleOrganizedContentRangeChange(this.organizedContent.length, 0, 0);
        // Dispatches handleOrganizedContentRangeChange:
        this._isListeningToOrganizedContentChanges = true;
        this._canDrawInitialContent = true;
        this.needsDraw = true;
    }

    _leTagIterationTemplate(template) {
        var body = template.document.body;

        if (body.children.length > 0) {
            //jshint -W106
            var ownerModuleId = this.ownerComponent._montage_metadata.moduleId;
            var label = this._montage_metadata.label;
            //jshint +W106
            this._leTagStarArgument(ownerModuleId, label, body);
        }
    }

    /**
     * This method is used both in `cleanupDeletedComponentTree` and the
     * internal `_handleInnerTemplateChange` functions, to retract all drawn
     * iterations from the document, prepare all allocated iterations for
     * garbage collection, and pause observation of the controller's
     * iterations.
     * @private
     */
    _teardownIterationTemplate() {
        // stop listenting to controlled content changes until the new
        // iteration template is ready.  (at which point we will manually
        // dispatch handleOrganizedContentRangeChange with the entire
        // content of the array when _setupIterationTemplate has finished)
        this._isListeningToOrganizedContentChanges = false;
        // simulate removal of all iterations from the controller to purge
        // the iterations and _drawnIterations.
        this.handleOrganizedContentRangeChange(0, this.organizedContent.length, 0);

        // prepare all the free iterations and their child component trees
        // for garbage collection
        this._purgeFreeIterations();

        // purge the existing iterations
        this._iterationTemplate = null;
        this._iterationForElement.clear();
        this._requestedIterations = 0;
        this._createdIterations = 0;
        this._canDrawInitialContent = false;
        this._selectionPointer = null;
        this.activeIterations.clear();
        this._dirtyClassListIterations.clear();
    }

    _purgeFreeIterations() {
        for (var i = 0; i < this._freeIterations.length; i++) {
            var iteration = this._freeIterations[i];
            for (var j = 0; j < iteration._childComponents.length; j++) {
                var childComponent = iteration._childComponents[j];
                this.removeChildComponent(childComponent);
                childComponent.cleanupDeletedComponentTree(true); // true cancels bindings
            }
        }
        this._freeIterations.clear();
    }

    // TODO(@aadsm) doc
    /**
     * @private
     */
    _expandIterationTemplateParameters(template) {
        var owner = this,
            argumentsTemplate,
            collisionTable,
            externalLabels,
            objects,
            instances,
            expansionResult,
            newLabel,
            labels,
            metadata;

        // Crawl up the template chain while there are parameters to expand
        // in the iteration template.
        while (template.hasParameters()) {
            owner = owner.ownerComponent;
            expansionResult = template.expandParameters(owner);

            if (owner._ownerDocumentPart) {
                argumentsTemplate = owner._ownerDocumentPart.template;
                objects = owner._ownerDocumentPart.objects;

                // Associate the new external objects with the objects in the
                // instantiation of argumentsTemplate.
                externalLabels = template.getSerialization().getExternalObjectLabels();
                instances = template.getInstances();

                labels = expansionResult.labels;
                collisionTable = expansionResult.labelsCollisions;

                for (var i = 0, label; (label = labels[i]); i++) {
                    if (collisionTable && label in collisionTable) {
                        newLabel = collisionTable[label];
                    } else {
                        newLabel = label;
                    }

                    // Setup external objects and configure the correct require,
                    // label and owner for the objects that came from the
                    // template arguments.
                    if (externalLabels.indexOf(newLabel) >= 0) {
                        instances[newLabel] = objects[label];
                    } else {
                        metadata = argumentsTemplate.getObjectMetadata(label);
                        if (!metadata.owner) {
                            metadata.owner = objects.owner;
                        }
                        template.setObjectMetadata(newLabel, metadata.require, metadata.label, metadata.owner);
                    }
                }
            }
        }
    }

    /**
     * Creates a new iteration and sets up a new instance of the iteration
     * template.  Ensures that only one iteration is being instantiated at a
     * time to guarantee that `currentIteration` can be reliably bound to the
     * particular iteration.
     * @private
     */
    _createIteration() {
        var self = this,
            iteration = new this.Iteration().initWithRepetition(this);

        this._iterationCreationPromise = this._iterationCreationPromise.then(function () {
            var _document = self.element.ownerDocument,
                instances,
                promise;

            // We need to extend the instances of the template to add the
            // iteration object that is specific to each iteration template
            // instance.
            instances = self._iterationTemplate.getInstances();
            instances = Object.create(instances);
            instances[self._iterationLabel] = iteration;

            //Benoit: Not sure this promise is actually needed anymore with repetitionIdentifer:iteration being on the temmplateObjects
            promise = self._iterationTemplate.instantiateWithInstances(instances, _document).then(function (part) {
                part.parentDocumentPart = self._ownerDocumentPart;
                iteration._templateDocumentPart = part;
                part.loadComponentTree().then(function () {
                    if (logger.isDebug) {
                        logger.debug("Iteration:%s component tree loaded.", Object.hash(iteration));
                    }
                    iteration._fragment = part.fragment;
                    // It is significant that _childComponents are assigned
                    // *after* the component tree has finished loading
                    // because this signals to the iteration that it should
                    // synchronize the child components with the repetition
                    // based on whether the iteration should be on the DOM
                    // hereafter.
                    iteration._childComponents = part.childComponents;
                    self.constructIteration(iteration);
                });

                return iteration;
            });

            return promise.then(null, function (error) {
                // but regardless of whether this iteration failed, allow
                // another iteration to be created
                console.error(error);
            });
        });

        this._requestedIterations++;
        return iteration;
    }

    /**
     * @private
     */
    // This utility method for the completion of _createIteration.
    constructIteration(iteration) {
        this._createdIterations++;

        if (this._createdIterations >= this._requestedIterations) {
            this.needsDraw = true;
            // TODO: When we change the canDraw() function of a component
            // we need to _canDraw = true whenever we request a draw.
            // This is because if the component gets into a state where it
            // is part of the draw cycle but not able to draw (canDraw()
            // === false) its needsDraw property is not set to false and
            // further needsDraw = true will result in a noop, the only way
            // to make the component draw again is by informing the root
            // component directly that it can draw now, and this is done by
            // _canDraw = true. Another option is to make its parent draw,
            // but we probably don't want that.
            this._canDraw = true;
        }
    }

    /**
     * Reacts to changes in the controller's organized content by altering the
     * modeled iterations.  This may require additional iterations to be
     * instantiated.  The repetition may redraw when all of the instantiated
     * iterations have finished loading.
     *
     * This method is dispatched in response to changes to the organized
     * content but only while the repetition is prepared to instantiate
     * repetitions.  Any time the repetition needs to change its inner
     * template, or when it is setting up its initial inner template, the
     * repetition silences the organizedContent range change listener and
     * manually calls this method as if organizedContent were cleared out, to
     * cause all of the iterations to be collected and removed from the
     * document.  When the iteration template is ready again, it manually
     * dispatches this method again as if the organizedContent had been
     * repopulated, then resumes listening for changes.
     *
     * Bindings react instantly to the change in the iteration model.  The draw
     * method synchronizes `index` and `_drawnIndex` on each iteration as it
     * rearranges `_drawnIterations` to match the order and content of the
     * `iterations` array.
     *
     * @private
     */
    handleOrganizedContentRangeChange(plusLength, minusLength, index) {
        var start = index,
            freedIterations,
            freedIteration,
            newIterations, // isDebugOnly
            iterations = this.iterations,
            reusableIterationsCount = Math.min(plusLength, minusLength),
            removeIterationsCount = minusLength - reusableIterationsCount,
            addIterationsCount = plusLength - reusableIterationsCount,
            organizedContent = this.organizedContent,
            i,
            j;

        if (logger.isDebug) {
            logger.debug(
                "Repetition:%s content changed +%s@%s %O -%s %O ",
                Object.hash(this),
                plusLength ? plusLength : 0,
                index,
                minusLength ? minusLength : 0
            );
            logger.debug(
                "Repetition:%s +%s -%s iterations",
                Object.hash(this),
                addIterationsCount,
                removeIterationsCount
            );
        }
        if (this._iterationTemplate.isDirty) {
            this._iterationTemplate.refresh();
        }

        // This is an optimization for a common case with the Flow that
        // avoids shifting around with the iterations and free iterations
        // array.  If the number of added and removed content values are
        // the same, which is what happens if a value is set at an index,
        // it is unnecessary to splice the corresponding index in and out,
        // and unnecessary to even check whether more iterations need to be
        // allocated.

        for (i = 0; i < reusableIterationsCount; i++, index++) {
            iterations[index].object = organizedContent[index];
        }

        if (removeIterationsCount > 0) {
            // Subtract iterations
            freedIterations = iterations.splice(index, removeIterationsCount);

            // Notify these iterations that they have been recycled,
            // particularly so they know to disable animations with the
            // "no-transition" CSS class.
            // Add them back to the free list so they can be reused
            for (i = 0; i < removeIterationsCount; i++) {
                freedIteration = freedIterations[i];
                freedIteration.recycle();
                if (!freedIteration.isDirty) {
                    this._freeIterations.push(freedIteration);
                }
            }
        }

        if (logger.isDebug) {
            newIterations = [];
        }

        if (addIterationsCount > 0) {
            // Create more iterations if we will need them
            while (this._freeIterations.length < addIterationsCount) {
                this._freeIterations.push(this._createIteration());
                if (logger.isDebug) {
                    newIterations.push(this._freeIterations[this._freeIterations.length - 1]);
                }
            }
            // Add iterations
            var plusIterations = new Array(addIterationsCount);
            for (i = reusableIterationsCount, j = 0; i < plusLength; i++, j++) {
                var iteration = this._freeIterations.pop();
                if (logger.isDebug) {
                    if (!newIterations.has(iteration)) {
                        logger.debug("Repetition:%s reusing %s", Object.hash(this), Object.hash(iteration));
                    }
                }
                iteration.object = organizedContent[start + i];
                if (logger.isDebug) {
                    logger.debug(
                        "Repetition:%s Iteration:%s object set to: %",
                        Object.hash(this),
                        Object.hash(iteration),
                        iteration.object
                    );
                }

                plusIterations[j] = iteration;
            }
            iterations.swap(index, 0, plusIterations);
        }

        if (removeIterationsCount > 0 || addIterationsCount > 0) {
            // Update indexes for all subsequent iterations
            this._updateIndexes(index);
        }
    }

    /**
     * Used by handleOrganizedContentRangeChange to update the controller index
     * of every iteration following a change.
     * @private
     */
    _updateIndexes(startIndex) {
        var iterations = this.iterations,
            index = startIndex;
        for (; index < iterations.length; index++) {
            iterations[index].index = index;
        }
    }

    _addDirtyClassListIteration_forEach_callback(element, index, iteration) {
        var component;
        if (element && (component = element.component)) {
            // If the element has a component then use the component's
            // classList and let it handle drawing...
            component.classList[iteration.active ? "add" : "remove"]("active");
            component.classList[iteration.selected ? "add" : "remove"]("selected");
            component.classList.remove("no-transition");
        } else {
            // ...otherwise we will handle the drawing of the classes
            // on plain elements ourselves
            this._dirtyClassListIterations.add(iteration);
        }
    }

    _addDirtyClassListIteration(iteration) {
        iteration.forEachElement(this._addDirtyClassListIteration_forEach_callback, this);
    }

    /**
     * @private
     */
    canDraw() {
        // block for the usual component-related issues
        var canDraw = this.canDrawGate.value;

        // block until we have created enough (iterations to draw
        canDraw = canDraw && this._requestedIterations <= this._createdIterations;
        // block until we can draw initial content if we have not already
        canDraw = canDraw && (this._initialContentDrawn || this._canDrawInitialContent);

        // TODO: we're going to comment this out for now at least because
        // the repetition can get into a dead lock in the case of a nested
        // repetition (a repetition that has another repetition as direct
        // child component). It's possible to get into a state where the
        // inner repetition will never be able to draw unless the outer
        // repetition draws first. Hopefully the DrawManager will be able
        // to solve this. - @aadsm
        // block until all child components can draw
        //if (canDraw) {
        //    for (var i = 0; i < this.childComponents.length; i++) {
        //        var childComponent = this.childComponents[i];
        //        if (!childComponent.canDraw()) {
        //            canDraw = false;
        //        }
        //    }
        //}

        return canDraw;
    }

    _draw_forEachIterationElement_callback(element, index, iteration) {
        // Only update classes that don't have a component, they
        // are taken care of in _addDirtyClassListIteration
        if (element.component) {
            return;
        }
        element.classList[iteration.active ? "add" : "remove"]("active");
        element.classList[iteration.selected ? "add" : "remove"]("selected");

        // While we're at it, if the "no-transition" class has been
        // added to this iteration, we will need to remove it in
        // the next draw to allow the iteration to animate.
        element.classList.remove("no-transition");
    }

    /**
     * @private
     */
    draw() {
        var _draw_forEachIterationElement_callback = this._draw_forEachIterationElement_callback;

        if (!this._initialContentDrawn) {
            this._drawInitialContent();
            this._initialContentDrawn = true;
        }

        // Synchronize iterations and _drawnIterations

        // Retract iterations that should no longer be visible
        for (let index = this._drawnIterations.length - 1; index >= 0; index--) {
            if (this._drawnIterations[index].index === null) {
                this._drawnIterations[index].retractFromDocument();
            }
        }

        // Inject iterations if they are not already in the right location
        for (let index = 0, iterationsLength = this.iterations.length, iteration; index < iterationsLength; index++) {
            iteration = this.iterations[index];
            if (iteration._drawnIndex !== iteration.index && iteration.isComponentTreeLoaded()) {
                iteration.injectIntoDocument(index);
            }
        }

        // Update class lists
        var iterations = this._dirtyClassListIterations.toArray();
        // Note that the iterations list must be cleared first because we
        // remove the "no-transition" class during the update if we find
        // it, which in turn schedules another draw and adds the iteration
        // back to the schedule.
        this._dirtyClassListIterations.clear();

        for (let i = 0, countI = iterations.length; i < countI; i++) {
            if (iterations[i].isComponentTreeLoaded()) {
                iterations[i].forEachElement(_draw_forEachIterationElement_callback, this);
            }
        }

        if (this._dropIndicatorFrame || this._dropIndicatorElement) {
            this._drawDropIndicator();
        }
    }

    /**
     * @private
     */
    _drawInitialContent() {
        var element = this.element;
        var childNodesCount = element.childNodes.length;
        for (var i = 0; i < childNodesCount; i++) {
            element.removeChild(element.firstChild);
        }
        var bottomBoundary = element.ownerDocument.createTextNode("");
        element.appendChild(bottomBoundary);
        this._boundaries.push(bottomBoundary);
    }

    /**
     * @private
     */
    // Used by the insertion and retraction operations to update the drawn
    // indexes of every iteration following a change.
    _updateDrawnIndexes(drawnIndex) {
        var drawnIterations = this._drawnIterations;
        for (; drawnIndex < drawnIterations.length; drawnIndex++) {
            drawnIterations[drawnIndex]._drawnIndex = drawnIndex;
        }
    }

    /**
     * @private
     */
    // Called by constructor to monitor changes to isSelectionEnabled and arrange
    // the appropriate event listeners.
    handleIsSelectionEnabledChange(selectionTracking) {
        if (selectionTracking) {
            this._enableSelectionTracking();
        } else {
            this.selection.clear();
            this._disableSelectionTracking();
        }
    }

    /**
     * @private
     */
    // Called by handleIsSelectionEnabledChange in response to
    // isSelectionEnabled becoming true.
    _enableSelectionTracking() {
        this._pressComposer.addEventListener("pressStart", this, false);
        /*
            Quick test to eventually listen for press event coming from within.
            If iterations component use a press composer, their's will win as deeper
            but the repetion should still know about what's going on.

            However, if a button is pressed within an iteration, it might not means
            the iteration it belongs to should become the selected one?
        */
        // this.addEventListener("pressStart", this, false);
    }

    /**
     * @private
     */
    // Called by handleIsSelectionEnabledChange in response to
    // isSelectionEnabled becoming false.
    _disableSelectionTracking() {
        this._pressComposer.removeEventListener("pressStart", this, false);
    }

    handlePressStart(pressEvent) {
        var iteration = this._findIterationContainingElement(pressEvent.targetElement);

        if (iteration) {
            this._startX = pressEvent.clientX;
            this._startY = pressEvent.clientY;

            this.__pressComposer.addEventListener("press", this, false);
            this.__pressComposer.addEventListener("pressCancel", this, false);

            iteration.shouldBecomeActive = true;
            this._currentActiveIteration = iteration;
        }
    }

    /**
     * @private
     */
    _ignoreSelection() {
        if (this._currentActiveIteration) {
            this._currentActiveIteration.shouldBecomeActive = false;
            this._currentActiveIteration.active = false;
            this._currentActiveIteration = null;
        }

        this.activeIterations.clear();

        this._startX = 0;
        this._startY = 0;

        this.__pressComposer.removeEventListener("press", this, false);
        this.__pressComposer.removeEventListener("pressCancel", this, false);
    }

    /**
     * @private
     */
    handlePressCancel() {
        this._ignoreSelection();
    }

    handlePress(event) {
        var iteration = this._findIterationContainingElement(event.targetElement);

        // And select it, if there is one
        if (iteration && this._currentActiveIteration === iteration) {
            iteration.active = false;

            if (!iteration.selected) {
                // If we are at max selection length, we need to ignore this selection
                if (this.selectedIndexes.length == this.contentController.maxSelectionLength) {
                    this._ignoreSelection();
                    return;
                } else {
                    iteration.selected = true;
                }
            } else if (this.allowsMultipleSelection) {
                iteration.selected = false;
            }
        }

        //this.dispatchEvent("press");

        this._ignoreSelection();
    }

    /**
     * Finds the iteration that contains an element within the repetition.
     * This requires the repetition to maintain an index of all of the
     * <em>shallow</em> child elements of an iteration, _iterationForElement.
     * It does so in the Iteration.injectIntoDocument, but is only
     * approximately accurate since technically the child components of an
     * iteration may add and remove siblings after injection.  For the purpose
     * of selection, we caution the user to wrap any dynamic elements in a
     * static wrapper.
     * @private
     */
    _findIterationContainingElement(element) {
        // Walk the document upward until we find the repetition and
        // a direct child of the repetition element.  The direct
        // child must be tracked by the repetition.
        var child;
        while (element) {
            if (element === this.element) {
                return this._iterationForElement.get(child);
            }
            child = element;
            element = element.parentNode;
        }
    }

    // Drag & Drop reordering
    // ----------------------

    /**
     * Called when `isDraggable` changes to register the repetition as both a
     * drag source and a drop destination for its own iterations.
     * @private
     */
    _enableDragging() {
        this.draggable = true;
        this.droppable = true;
        this.addEventListener("dragstart", this, false);
        this.addEventListener("dragenter", this, false);
        this.addEventListener("dragover", this, false);
        this.addEventListener("dragleave", this, false);
        this.addEventListener("drop", this, false);
        this.addEventListener("dragend", this, false);

        if (this.inDocument) {
            this.registerDraggable();
            this.registerDroppable();
        }
    }

    /**
     * @private
     */
    _disableDragging() {
        if (this.inDocument) {
            this.unregisterDraggable();
            this.unregisterDroppable();
        }

        this.draggable = false;
        this.droppable = false;
        this.removeEventListener("dragstart", this, false);
        this.removeEventListener("dragenter", this, false);
        this.removeEventListener("dragover", this, false);
        this.removeEventListener("dragleave", this, false);
        this.removeEventListener("drop", this, false);
        this.removeEventListener("dragend", this, false);
        this._draggedIteration = null;
        this._setDropIndicatorFrame(null);
    }

    /**
     * Starts dragging the iteration under the pointer. The iteration's
     * element is hidden while it is being dragged (move operation) and the
     * repetition is the only valid drop target.
     * @private
     */
    handleDragstart(event) {
        if (event.target !== this) {
            return;
        }

        var element = document.elementFromPoint(event.clientX, event.clientY),
            iteration = element && this._findIterationContainingElement(element),
            draggedElement = iteration && iteration.firstElement,
            dataTransfer = event.dataTransfer;

        if (!draggedElement) {
            // Not over an iteration (e.g. padding of the repetition).
            event.preventDefault();
            return;
        }

        this._draggedIteration = iteration;

        dataTransfer.effectAllowed = "move";
        dataTransfer.dragEffect = "move";
        dataTransfer.draggedElement = draggedElement;
        dataTransfer.draggedObject = iteration.object;
        dataTransfer.dropTargetCandidates.add(this);
    }

    /**
     * Moves the dragged iteration's object in the content before or after the
     * iteration under the pointer, depending on which half of that iteration
     * (left/right when laid out horizontally, top/bottom when vertically) the
     * pointer is in.
     * @private
     */
    handleDrop(event) {
        if (event.target !== this) {
            return;
        }

        this._setDropIndicatorFrame(null);

        var draggedIteration = this._draggedIteration,
            dropPosition = draggedIteration && this._dropPositionAtPoint(event.clientX, event.clientY);

        if (dropPosition) {
            this._moveIterationContent(draggedIteration, dropPosition.iteration, dropPosition.insertAfter);
        }
    }

    /**
     * @private
     */
    handleDragend(event) {
        if (event.target === this) {
            this._draggedIteration = null;
            this._setDropIndicatorFrame(null);
        }
    }

    /**
     * Shows the drop indicator where the dragged iteration would be inserted.
     * @private
     */
    handleDragenter(event) {
        this.handleDragover(event);
    }

    /**
     * @private
     */
    handleDragover(event) {
        if (event.target !== this) {
            return;
        }

        var dropPosition = this._draggedIteration && this._dropPositionAtPoint(event.clientX, event.clientY);

        this._setDropIndicatorFrame(dropPosition ? this._dropIndicatorFrameForPosition(dropPosition) : null);
    }

    /**
     * @private
     */
    handleDragleave(event) {
        if (event.target === this) {
            this._setDropIndicatorFrame(null);
        }
    }

    /**
     * Determines where the dragged iteration would be inserted if dropped at
     * the given point: before or after the returned `iteration`, depending on
     * which half of it (left/right when laid out horizontally, top/bottom when
     * vertically) the point is in.
     * @private
     * @returns {?{iteration: Iteration, rect: Object, isHorizontal: boolean, insertAfter: boolean}}
     */
    _dropPositionAtPoint(x, y) {
        var draggedIteration = this._draggedIteration;

        if (!draggedIteration || draggedIteration.index === null) {
            return null;
        }

        var iteration = this._findDropTargetIteration(x, y, draggedIteration),
            rect = iteration && this._iterationBoundingRect(iteration);

        if (!rect) {
            return null;
        }

        var isHorizontal = this._isHorizontalLayoutAroundIteration(iteration, draggedIteration, rect);

        return {
            iteration: iteration,
            rect: rect,
            isHorizontal: isHorizontal,
            insertAfter: isHorizontal ? x > rect.left + rect.width / 2 : y > rect.top + rect.height / 2,
        };
    }

    /**
     * Computes the viewport frame of the drop indicator line: along the edge of
     * the target iteration where the dragged iteration would be inserted,
     * centered in the gap with the adjacent iteration when they are on the
     * same row (or column).
     * @private
     */
    _dropIndicatorFrameForPosition(dropPosition) {
        var rect = dropPosition.rect,
            insertAfter = dropPosition.insertAfter,
            isHorizontal = dropPosition.isHorizontal,
            thickness = this.dropIndicatorThickness,
            neighborRect = this._adjacentIterationBoundingRect(dropPosition.iteration, insertAfter ? 1 : -1),
            edge;

        if (isHorizontal) {
            edge = insertAfter ? rect.right : rect.left;
            if (neighborRect && neighborRect.top < rect.bottom && neighborRect.bottom > rect.top) {
                edge = insertAfter ? (rect.right + neighborRect.left) / 2 : (neighborRect.right + rect.left) / 2;
            }

            return { left: edge - thickness / 2, top: rect.top, width: thickness, height: rect.height };
        }

        edge = insertAfter ? rect.bottom : rect.top;
        if (neighborRect && neighborRect.left < rect.right && neighborRect.right > rect.left) {
            edge = insertAfter ? (rect.bottom + neighborRect.top) / 2 : (neighborRect.bottom + rect.top) / 2;
        }

        return { left: rect.left, top: edge - thickness / 2, width: rect.width, height: thickness };
    }

    /**
     * Returns the bounding rect of the closest visible iteration, other than
     * the dragged one, before (`direction` -1) or after (`direction` 1) the
     * given iteration.
     * @private
     */
    _adjacentIterationBoundingRect(iteration, direction) {
        var drawnIterations = this._drawnIterations,
            candidate,
            rect,
            i;

        for (i = iteration._drawnIndex + direction; i >= 0 && i < drawnIterations.length; i += direction) {
            candidate = drawnIterations[i];
            if (candidate !== this._draggedIteration && (rect = this._iterationBoundingRect(candidate))) {
                return rect;
            }
        }

        return null;
    }

    /**
     * Schedules a draw if the drop indicator frame changed. A null frame hides
     * the indicator.
     * @private
     */
    _setDropIndicatorFrame(frame) {
        var current = this._dropIndicatorFrame;

        if (
            current === frame ||
            (current &&
                frame &&
                current.left === frame.left &&
                current.top === frame.top &&
                current.width === frame.width &&
                current.height === frame.height)
        ) {
            return;
        }

        this._dropIndicatorFrame = frame;
        this.needsDraw = true;
    }

    /**
     * Creates the drop indicator element. It is positioned in viewport
     * coordinates on the document body so it does not affect the layout of
     * the iterations (and can be shown for any kind of repetition element,
     * e.g. a <ul> or <tbody>). It can be styled with the
     * `mod-Repetition-dropIndicator` class.
     * @private
     */
    _createDropIndicatorElement() {
        var ownerDocument = this.element.ownerDocument,
            element = ownerDocument.createElement("div"),
            style = element.style;

        element.className = "mod-Repetition-dropIndicator";
        style.position = "fixed";
        style.pointerEvents = "none";
        style.zIndex = "2147483647";
        style.boxSizing = "border-box";

        // Default look, inserted first in <head> so that any application
        // stylesheet can override it.
        if (!ownerDocument.getElementById("mod-Repetition-dropIndicator-style")) {
            var styleElement = ownerDocument.createElement("style"),
                head = ownerDocument.head || ownerDocument.documentElement;

            styleElement.id = "mod-Repetition-dropIndicator-style";
            styleElement.textContent =
                ".mod-Repetition-dropIndicator { background-color: #0A84FF; border-radius: 1px; }";
            head.insertBefore(styleElement, head.firstChild);
        }

        return element;
    }

    /**
     * @private
     */
    _drawDropIndicator() {
        var frame = this._dropIndicatorFrame,
            element = this._dropIndicatorElement;

        if (!frame) {
            if (element && element.parentNode) {
                element.parentNode.removeChild(element);
            }
            return;
        }

        if (!element) {
            element = this._dropIndicatorElement = this._createDropIndicatorElement();
        }

        var style = element.style;
        style.left = frame.left + "px";
        style.top = frame.top + "px";
        style.width = frame.width + "px";
        style.height = frame.height + "px";

        if (!element.parentNode) {
            element.ownerDocument.body.appendChild(element);
        }
    }

    /**
     * Finds the iteration under the given point, or the closest one if the
     * point is in a gap between iterations.
     * @private
     */
    _findDropTargetIteration(x, y, excludedIteration) {
        var element = document.elementFromPoint(x, y),
            iteration = element && this._findIterationContainingElement(element);

        if (iteration && iteration !== excludedIteration) {
            return iteration;
        }

        var drawnIterations = this._drawnIterations,
            closestIteration = null,
            closestDistance = Infinity,
            rect,
            dx,
            dy,
            distance,
            i;

        for (i = 0; i < drawnIterations.length; i++) {
            iteration = drawnIterations[i];
            if (iteration === excludedIteration || !(rect = this._iterationBoundingRect(iteration))) {
                continue;
            }

            dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
            dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
            distance = dx * dx + dy * dy;

            if (distance < closestDistance) {
                closestDistance = distance;
                closestIteration = iteration;
            }
        }

        return closestIteration;
    }

    /**
     * Returns the bounding rectangle of all the visible elements of an
     * iteration, or null if none of them is rendered.
     * @private
     */
    _iterationBoundingRect(iteration) {
        var rect = null;

        iteration.forEachElement(function (element) {
            var elementRect = element.getBoundingClientRect();

            if (elementRect.width || elementRect.height) {
                if (!rect) {
                    rect = {
                        left: elementRect.left,
                        top: elementRect.top,
                        right: elementRect.right,
                        bottom: elementRect.bottom,
                    };
                } else {
                    rect.left = Math.min(rect.left, elementRect.left);
                    rect.top = Math.min(rect.top, elementRect.top);
                    rect.right = Math.max(rect.right, elementRect.right);
                    rect.bottom = Math.max(rect.bottom, elementRect.bottom);
                }
            }
        });

        if (rect) {
            rect.width = rect.right - rect.left;
            rect.height = rect.bottom - rect.top;
        }

        return rect;
    }

    /**
     * Determines whether iterations flow horizontally around the given
     * iteration by comparing its position with an adjacent visible iteration.
     * Falls back to the repetition's flex direction when there is none.
     * @private
     */
    _isHorizontalLayoutAroundIteration(iteration, excludedIteration, rect) {
        var drawnIterations = this._drawnIterations,
            index = iteration._drawnIndex,
            neighborRect = null,
            candidate,
            i;

        for (i = index + 1; i < drawnIterations.length && !neighborRect; i++) {
            candidate = drawnIterations[i];
            if (candidate !== excludedIteration) {
                neighborRect = this._iterationBoundingRect(candidate);
            }
        }

        for (i = index - 1; i >= 0 && !neighborRect; i--) {
            candidate = drawnIterations[i];
            if (candidate !== excludedIteration) {
                neighborRect = this._iterationBoundingRect(candidate);
            }
        }

        if (neighborRect) {
            var dx = neighborRect.left + neighborRect.width / 2 - (rect.left + rect.width / 2),
                dy = neighborRect.top + neighborRect.height / 2 - (rect.top + rect.height / 2);

            return Math.abs(dx) > Math.abs(dy);
        }

        var style = window.getComputedStyle(this.element);

        return style.display.indexOf("flex") !== -1 && style.flexDirection.indexOf("row") === 0;
    }

    /**
     * @private
     */
    _contentIndexForIteration(iteration) {
        var content = this.content;

        return content[iteration.index] === iteration.object ? iteration.index : content.indexOf(iteration.object);
    }

    /**
     * Moves the object of `draggedIteration` in the content so that it ends up
     * right before (or after, if `insertAfter`) the object of
     * `targetIteration`. The move is applied as a single range change so the
     * selection is preserved.
     * @private
     */
    _moveIterationContent(draggedIteration, targetIteration, insertAfter) {
        var content = this.content;

        if (!content || typeof content.swap !== "function") {
            return;
        }

        var fromIndex = this._contentIndexForIteration(draggedIteration),
            toIndex = this._contentIndexForIteration(targetIteration);

        if (fromIndex === -1 || toIndex === -1) {
            return;
        }

        if (insertAfter) {
            toIndex++;
        }

        // Account for the removal of the dragged object from its original spot.
        if (toIndex > fromIndex) {
            toIndex--;
        }

        if (toIndex === fromIndex) {
            return;
        }

        var start = Math.min(fromIndex, toIndex),
            length = Math.abs(fromIndex - toIndex) + 1,
            objects = content.slice(start, start + length);

        if (fromIndex < toIndex) {
            objects.push(objects.shift());
        } else {
            objects.unshift(objects.pop());
        }

        content.swap(start, length, objects);
    }

    static {
        Component.defineProperties(Repetition.prototype, {
            /**
             * A getter and setter for the content of a repetition.  If you set the
             * content property of a repetition, it produces a range content controller
             * for you.  If you get the content property, it will reach into the
             * content controller to give you its content.
             *
             * The content represents the entire backing collection.  The content
             * controller may filter, sort, or otherwise manipulate the visible region
             * of the content.  The {@link Iteration#index} of each iteration
             * corresponds to the position within the visible region of the controller.
             * @type {Array.<Object>}
             */

            content: {
                get: function () {
                    if (this.contentController) {
                        return this.contentController.content;
                    }
                    return null;
                },
                set: function (value) {
                    this.contentController.content = value;
                },
            },

            /**
             * A range controller or instance with the same interface (
             * [iterations]{@link Repetition#iterations} and
             * [selection]{@link Repetition#selection} properties, where each
             * <iteration has `object` and `selected` properties).  The controller is
             * responsible for managing which contents are visible, selected, and the
             * order of their appearance.
             * @type {RangeController}
             */
            _contentController: {
                value: null,
            },

            contentController: {
                set: function (contentController) {
                    if (this._contentController !== contentController) {
                        this._contentController = contentController;
                    }
                },
                get: function () {
                    if (!this._contentController) {
                        this._contentController = new RangeController();
                    }

                    return this._contentController;
                },
            },

            /*
                Selection TODO:

                selection can't be bound on the outside because it's bound from the inside
                - using contentController.selection in the binding isn't really acceptable
                - if a binding is set on either selection or contentController.selection,
                we shouldn't have to manually set isSelectionEnabled to true.
                We should be overriding addOb
            */

            /**
             * When selection is enabled, each element in an iteration responds to
             * touch and click events such that the iteration is highlighted (with the
             * "active" CSS class) when the user touches or clicks it, and toggles
             * whether the corresponding content is selected.
             *
             * Selection may be enabled and disabled at any time.  The repetition
             * watches changes to this property.
             *
             * All repetitions support selection, whether it is used or not.  This
             * property merely dictates whether the repetition handles gestures for
             * selection.
             * @type {boolean}
             */
            isSelectionEnabled: { value: null },

            /**
             * When true, the iterations of the repetition can be reordered by
             * dragging and dropping them within the repetition. While being
             * dragged, an iteration is hidden from the list (move operation).
             * When dropped over another iteration, the dragged object is moved
             * in the content before that iteration if the pointer is in its
             * left (horizontal layout) or top (vertical layout) half, after it
             * otherwise.
             *
             * Only the first element of an iteration is hidden while dragging,
             * so iterations should have a single root element.
             * @type {boolean}
             */
            _isDraggable: { value: false },

            isDraggable: {
                get: function () {
                    return this._isDraggable;
                },
                set: function (value) {
                    value = !!value;

                    if (this._isDraggable !== value) {
                        this._isDraggable = value;

                        if (value) {
                            this._enableDragging();
                        } else {
                            this._disableDragging();
                        }
                    }
                },
            },

            /**
             * The iteration currently being dragged, if any.
             * @private
             */
            _draggedIteration: { value: null },

            /**
             * The thickness, in pixels, of the line shown between iterations
             * while dragging to indicate where the dragged iteration would be
             * inserted. The line can be styled with the
             * `mod-Repetition-dropIndicator` CSS class.
             * @type {number}
             */
            dropIndicatorThickness: { value: 2 },

            /**
             * Viewport frame of the drop indicator, or null when hidden.
             * @private
             */
            _dropIndicatorFrame: { value: null },

            /**
             * @private
             */
            _dropIndicatorElement: { value: null },

            allowsMultipleSelection: {
                set: function (allowsMultipleSelection) {
                    allowsMultipleSelection = !!allowsMultipleSelection;

                    if (this.contentController.allowsMultipleSelection !== allowsMultipleSelection) {
                        this.contentController.allowsMultipleSelection = allowsMultipleSelection;
                    }

                    if (allowsMultipleSelection && !this.isSelectionEnabled) {
                        this.isSelectionEnabled = true;
                    }
                },
                get: function () {
                    return this.contentController !== void 0 && this.contentController !== null
                        ? this.contentController.allowsMultipleSelection
                        : false;
                },
            },

            /**
             * The repetition maintains an array of every visible, selected iteration,
             * in the order of its appearance.  The user should not modify the selected
             * iterations array.
             * @type {Array.<Iteration>}
             */
            selectedIterations: { value: null },

            /**
             * The repetition maintains an array of the indexes of every selected
             * iteration.  The user should not modify the array.
             * @type {Array.<number>}
             */
            selectedIndexes: { value: null },

            /**
             * The user may determine which iterations are active by setting or
             * manipulating the content of the `activeIterations` array.  At present,
             * the repetition does not guarantee any particular order of appearance of
             * the contained iterations.
             * @type {Array.<Iteration>}
             */
            activeIterations: { value: null },

            /**
             * The repetition coordinates this array of repetition iterations.  Each
             * iteration tracks its corresponding content, whether it is selected,
             * whether it is active, and what CSS classes are applied on each of its
             * direct child nodes.  This array appears in the order that the iterations
             * will be drawn.  There is one repetition iteration for each controller
             * iteration.  The repetition iterations have more responsibilities than
             * the corresponding controller, but some of the properties are bound by
             * the same names, like `object` and `selected`.
             * @type {Array.<Iteration>}
             */
            iterations: { value: null },

            // For the template:
            // ----

            /**
             * Informs the super-type, `Component`, that there is no `repetition.html`.
             * @private
             */
            hasTemplate: { value: false },

            /**
             * A copy of `innerTemplate`, provided by the `Component` layer, that
             * produces the HTML and components for each iteration.  If this property
             * is `null`, it signifies that the template is in transition, either
             * during initialization or due to resetting `innerTemplate`.  In either
             * case, it is a reliable indicator that the repetition is responding to
             * controller iteration range changes, since that requires a functioning
             * template.
             * @private
             */
            _iterationTemplate: { value: null },

            /**
             * Informs Template that it is not safe to reference the initial DOM
             * contents of the repetition.
             * @see Component.clonesChildComponents
             * @private
             */
            clonesChildComponents: { value: true },

            __pressComposer: { value: null },

            _pressComposer: {
                get: function () {
                    if (!this.__pressComposer) {
                        this.__pressComposer = new PressComposer();
                        this.__pressComposer.lazyLoad = true;
                        this.addComposerForElement(this.__pressComposer, this.element);
                    }

                    return this.__pressComposer;
                },
            },

            // Implementation:
            // ----

            _cancelSelectionRangeChangeListener: {
                value: null,
            },

            _selection: {
                value: null,
            },

            selection: {
                get: function () {
                    return this._selection;
                },
                set: function (value) {
                    if (this.contentController) {
                        if (this.contentController.selection !== value) {
                            this.contentController.selection = value;
                        }
                        if (this._selection !== this.contentController.selection) {
                            this._selection = this.contentController.selection;
                        }
                        if (this._cancelSelectionRangeChangeListener) {
                            this._cancelSelectionRangeChangeListener();
                        }
                        if (value) {
                            this._cancelSelectionRangeChangeListener =
                                this.contentController.selection.addRangeChangeListener(this, "selection");
                            this.handleSelectionRangeChange(value, []);
                        } else {
                            this._cancelSelectionRangeChangeListener = null;
                        }
                    } else {
                        this._selection = value;
                    }
                },
            },

            _visibleIndexes: {
                value: null,
            },

            visibleIndexes: {
                get: function () {
                    return this._visibleIndexes;
                },
                set: function (value) {
                    if (this._visibleIndexes !== value) {
                        if (this._visibleIndexes && this._visibleIndexes.removeRangeChangeListener) {
                            this._visibleIndexes.removeRangeChangeListener(this, "visibleIndexes");
                        }
                        this._visibleIndexes = value;
                        if (this._visibleIndexes && this._visibleIndexes.addRangeChangeListener) {
                            this._visibleIndexes.addRangeChangeListener(this, "visibleIndexes");
                        }
                        this._updateOrganizedContent();
                    }
                },
            },

            __controllerOrganizedContent: {
                value: null,
            },

            _controllerOrganizedContent: {
                get: function () {
                    return this.__controllerOrganizedContent;
                },
                set: function (value) {
                    if (this.__controllerOrganizedContent !== value) {
                        if (
                            this.__controllerOrganizedContent &&
                            this.__controllerOrganizedContent.removeRangeChangeListener
                        ) {
                            this.__controllerOrganizedContent.removeRangeChangeListener(
                                this,
                                "controllerOrganizedContent"
                            );
                        }
                        this.__controllerOrganizedContent = value;
                        if (
                            this.__controllerOrganizedContent &&
                            this.__controllerOrganizedContent.addRangeChangeListener
                        ) {
                            this.__controllerOrganizedContent.addRangeChangeListener(
                                this,
                                "controllerOrganizedContent"
                            );
                        }
                        this._updateOrganizedContent();
                    }
                },
            },

            // Creating an iteration template:
            // ----

            /**
             * This is an FRB expression that becomes true when all of the requirements
             * for setting up an iteration template have been satisfied.
             * -   A component is not able to get its innerTemplate before being
             *     completely deserialized from the template and self means having
             *     access to its ownerDocumentPart.  This will happen when the
             *     repetition is asked to load its component tree during template
             *     instantiation.
             * -   We shouldn't set up the iteration template if the repetition
             *     received new content, we'll wait until contentDidLoad is called.
             *     The problem is that the new components from the new DOM are already
             *     in the component tree but not in the DOM, and since self function
             *     removes the child components from the repetition we lose them
             *     forever.
             * @private
             */
            _setupRequirements: {
                value: "[!_iterationTemplate.defined(),!_newDomContent.defined(),!_shouldClearDomContentOnNextDraw,_isComponentExpanded,_ownerDocumentPart.defined()].every{}",
            },

            _isListeningToOrganizedContentChanges: {
                value: false,
            },

            // Instantiating an iteration template:
            // ----

            _iterationLabel: {
                value: null,
            },
            /**
             * We can only create one iteration at a time because it is an asynchronous
             * operation and the "repetition.currentIteration" property may be bound
             * during this process.  If we were to attempt to instantiate multiple
             * iterations asynchronously, currentIteration and contentAtCurrentIteration
             * bindings would get interleaved.  The "_iterationCreationPromise"
             * synchronizes "createIteration", ensuring we only create one at a time,
             * waiting for the previous to either succeed or fail before attempting
             * another.
             * @private
             */
            _iterationCreationPromise: { value: null },

            // Reacting to changes in the controlled visible content:
            // ----

            /**
             * The content controller produces an array of iterations.  The controller
             * may come and go, but each instance of a repetition has its own array to
             * track the corresponding content controller's content, which gets emptied
             * and refilled by a range content binding  when the controller changes.
             * This is to simplify management of the repetition's controller iterations
             * range change listener.
             *
             * The controller iterations themselves instruct the repetition to display
             * an iteration at the corresponding position, and provide a convenient
             * interface for getting and setting whether the corresponding content is
             * selected.
             * @private
             */
            _controllerIterations: { value: null },

            /**
             * The drawn iterations get synchronized with the `iterations` array each
             * time the repetition draws.  The `draw` method simply walks down the
             * iterations and drawn iterations arrays, redacting drawn iterations if
             * they are not at the correct position and injecting the proper iteration
             * from the model in its place.
             * @private
             */
            _drawnIterations: { value: null },

            /**
             * @private
             */
            _freeIterations: { value: null },

            /**
             * An array of comment nodes that mark the boundaries between iterations on
             * the DOM.  When an iteration is retracted, the top boundary gets
             * retracted with it so the iteration at index N will always have boundary
             * N above it and N + 1 below it.  There must always be one more boundary
             * than there are iterations, representing the bottom boundary of the last
             * iteration.  That boundary gets added in first draw.
             * @private
             */
            _boundaries: { value: null },

            /**
             * A Set of iterations that have changed their CSS classes that are managed
             * by the repetition, "active", "selected", and "no-transition".
             * @private
             */
            _dirtyClassListIterations: { value: null },

            /**
             * The cumulative number of iterations that _createIteration has started
             * making.
             * @private
             */
            _requestedIterations: { value: null },

            /**
             * The cumulative number of iterations that _createIteration has finished
             * making.
             * @private
             */
            _createdIterations: { value: null },

            /**
             * In the first draw, the repetition gets rid of its innerHTML, which was
             * captured by the innerTemplate, and replaces it with the bottom boundary
             * marker comment.  This cannot be done until after the iteration template
             * is ready.
             *
             * This cycle may occur again if the innerTemplate is replaced.
             * @private
             */
            _canDrawInitialContent: { value: null },

            /**
             * Indicates that the first draw has come and gone and the repetition is
             * ready for business.
             * @private
             */
            _initialContentDrawn: { value: null },

            // Selection Tracking
            // ------------------

            /**
             * If `isSelectionEnabled`, the repetition captures the pointer, preventing
             * it from passing to parent components, for example for the purpose of
             * scrolling.
             * @private
             */
            _selectionPointer: { value: null },

            /**
             * Original vertical coordinate of a touchstart/mousedown
             *
             * @type {number}
             * @private
             */
            _startX: { value: 0 },

            /**
             * Original horizontal coordinate of a touchstart/mousedown
             *
             * @type {number}
             * @private
             */
            _startY: { value: 0 },

            /**
             * Pointer to the current active Iteration
             *
             * @type {object}
             * @private
             */
            _currentActiveIteration: { value: null },

            // Polymorphic helper types
            // ------------------------

            /**
             * The Iteration type for this repetition.  The repetition calls `new
             * this.Iteration()` to make new instances of iterations, so a child class
             * of `Repetition` may provide an alternate implementation of `Iteration`.
             * @private
             */
            Iteration: { value: Iteration, serializable: false }
        });
    }
}
