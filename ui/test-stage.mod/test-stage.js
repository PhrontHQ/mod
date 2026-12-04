/*global require, exports*/

const Montage = require("core/core").Montage;
const Component = require("ui/component").Component;

exports.TestStage = class TestStage extends Component {
    pillarOptions = [{label: "Safety", visual: "../assets/fps_safety.svg"},{label: "Quality", visual: "../assets/fps_quality.svg"},{label: "Delivery", visual: "../assets/fps_delivery.svg"},{label: "Cost", visual: "../assets/fps_cost.svg"},{label: "People", visual: "../assets/fps_people.svg"},{label: "Maintenance", visual: "../assets/fps_maintenance.svg"}];
    controlCenterOptions = [{label: "DCC"}, {label: "BCC"}, {label: "ACC"}];



    handlePillarControlsAction() {
        console.log("Pillar controls action triggered");
        this.modal.show();
    }



};
