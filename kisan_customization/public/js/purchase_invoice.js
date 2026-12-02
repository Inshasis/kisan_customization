frappe.provide("kisan_customization.purchase_invoice");

kisan_customization.broker_commission.bind("Purchase Invoice");
kisan_customization.delivery_payment_days.bind("Purchase Invoice");

frappe.ui.form.on("Purchase Invoice", {
	custom_deducation(frm) {
			open_deductions_dialog(frm);
	}
});

const HIDDEN_PI_CREATE_BUTTONS = [__("Return / Debit Note")];

function hide_purchase_invoice_create_options(frm) {
	HIDDEN_PI_CREATE_BUTTONS.forEach((label) => {
		frm.remove_custom_button(label, __("Create"));
	});
}

function patch_purchase_invoice_controller() {
	const PIController = erpnext.accounts?.PurchaseInvoice;
	if (!PIController || PIController.prototype.__kisan_hide_create_patched) {
		return;
	}

	const original_refresh = PIController.prototype.refresh;

	PIController.prototype.refresh = function (...args) {
		const result = original_refresh.apply(this, args);
		if (kisan_customization.transaction_mode.is_kisan_custom(this.frm)) {
			hide_purchase_invoice_create_options(this.frm);
			toggle_kisan_submit_button(this.frm);
		}
		return result;
	};

	PIController.prototype.__kisan_hide_create_patched = true;
}

patch_purchase_invoice_controller();

const PI_HIDE_ON_RETURN_EXTRA_TOTAL_FIELDS = [
	"total_net_weight",
	"base_total",
	"base_net_total",
	"column_break_50",
];

const PI_HIDE_ON_RETURN_FIELDS = [
	"custom_bag_details_section",
	"custom_bag_details",
	"custom_weight_info_section",
	"custom_total_bags",
	"custom_total_gross_weight",
	"custom_total_arrival_weight",
	"custom_weight_deduction",
	"custom_bag_deduction",
	"custom_bag_deduction_amount",
	"custom_weight_deduction_amount",
	"custom_deductions_section",
	"custom_deductions",
	"custom_supplier_invoice_amount",
	"custom_section_break_lqipi",
	"custom_broker",
	"custom_column_break_1ked0",
	"custom_commission_type",
	"custom_commission_percent",
	"custom_commission_amount",
	"custom_broker_commission_amount",
];

const PI_TOTAL_FIELDS_ALWAYS_VISIBLE = [
	"total_qty",
	"total",
	"net_total",
	"base_total",
	"base_net_total",
];

function get_pi_return_hidden_fields(frm) {
	const fields = PI_HIDE_ON_RETURN_FIELDS.concat(PI_HIDE_ON_RETURN_EXTRA_TOTAL_FIELDS);
	Object.keys(frm.fields_dict || {}).forEach((fieldname) => {
		if (/^custom_weight_column_break|^custom_column_break_weight/.test(fieldname)) {
			fields.push(fieldname);
		}
	});
	return [...new Set(fields)];
}

function toggle_return_pi_sections(frm) {
	const is_return = cint(frm.doc.is_return);
	if (!is_return) {
		return;
	}

	get_pi_return_hidden_fields(frm).forEach((fieldname) => {
		if (!frm.fields_dict[fieldname]) {
			return;
		}
		frm.toggle_display(fieldname, false);
		frm.set_df_property(fieldname, "hidden", 1);
	});

	PI_TOTAL_FIELDS_ALWAYS_VISIBLE.forEach((fieldname) => {
		if (frm.fields_dict[fieldname]) {
			frm.toggle_display(fieldname, true);
			frm.set_df_property(fieldname, "hidden", 0);
		}
	});
}

kisan_customization.purchase_invoice.apply_return_layout = toggle_return_pi_sections;

frappe.ui.form.on("Purchase Invoice", {
	setup() {
		patch_purchase_invoice_controller();
	},

	onload(frm) {
		toggle_return_pi_sections(frm);
		if (kisan_customization.transaction_mode.is_kisan_custom(frm)) {
			load_kisan_pi_item_weight_config(frm);
		} else {
			toggle_pi_item_gross_weight_column(frm);
		}
		if (
			kisan_customization.transaction_mode.is_kisan_custom(frm) &&
			frm.doc[kisan_customization.transaction_mode.FIELD]
		) {
			kisan_customization.transaction_mode.init_kisan_purchase_invoice_ui(frm);
		}
		style_deduction_section_button(frm);
	},

	kisan_transaction_mode_set(frm) {
		toggle_pi_item_gross_weight_column(frm);
		if (!kisan_customization.transaction_mode.is_kisan_custom(frm)) {
			return;
		}
		kisan_customization.transaction_mode.init_kisan_purchase_invoice_ui(frm);
		style_deduction_section_button(frm);
	},

	is_return(frm) {
		toggle_return_pi_sections(frm);
	},

	refresh(frm) {
		toggle_pi_item_gross_weight_column(frm);
		if (
			kisan_customization.transaction_mode.is_kisan_custom(frm) &&
			frm.doc[kisan_customization.transaction_mode.FIELD]
		) {
			load_bag_type_options(frm);
		}
		toggle_return_pi_sections(frm);

		if (!frm.is_new()) {
			add_post_submit_buttons(frm);
		}

		if (
			frm.is_new() ||
			frm.doc.is_return ||
			!kisan_customization.transaction_mode.is_kisan_custom(frm)
		) {
			return;
		}

		if (can_show_deduction_button(frm)) {
			const total = get_existing_deduction_total(frm);
			const currency = frm.doc.currency || frappe.defaults.get_global_default("currency");
			const label =
				total > 0
					? __("Deductions") + ` (${format_currency(total, currency)})`
					: __("Deductions");

			frm.add_custom_button(label, () => open_deductions_dialog(frm));
		}

		style_deduction_section_button(frm);
		toggle_kisan_submit_button(frm);
	},

	custom_deductions(frm) {
		toggle_kisan_submit_button(frm);
	},

	before_save(frm) {
		if (
			!kisan_customization.transaction_mode.is_kisan_custom(frm) ||
			frm.doc.is_return ||
			frm.doc.__accept_gross_over_invoice
		) {
			if (frm.doc.__accept_gross_over_invoice) {
				delete frm.doc.__accept_gross_over_invoice;
			}
			return;
		}

		if (!has_item_gross_over_invoice_qty(frm)) {
			return;
		}

		return new Promise((resolve) => {
			frappe.confirm(
				__(
					"Gross wt more than invoice wt, do you wish to accept and proceed?",
					null,
					"Gross weight confirmation on Purchase Invoice save"
				),
				() => {
					frm.doc.__accept_gross_over_invoice = 1;
					resolve();
				},
				() => {
					frappe.validated = false;
					resolve();
				}
			);
		});
	},

	custom_total_bags(frm) {
		recalculate_all_bag_rows(frm);
	},

	custom_total_gross_weight(frm) {
		if (kisan_customization.transaction_mode.is_kisan_custom(frm) && !frm.doc.is_return) {
			sync_total_gross_weight_from_items(frm);
		}
		recalculate_all_bag_rows(frm);
	},

	total_qty(frm) {
		update_deduction_header_fields(frm);
	},

	items_add(frm) {
		sync_total_gross_weight_from_items(frm);
		recalculate_all_bag_rows(frm);
	},

	items_remove(frm) {
		sync_total_gross_weight_from_items(frm);
		recalculate_all_bag_rows(frm);
	},

	validate(frm) {
		if (!kisan_customization.transaction_mode.is_kisan_custom(frm)) {
			return;
		}

		sync_total_gross_weight_from_items(frm);
		validate_supplier_invoice_amount_client(frm);

		const total_bags = flt(frm.doc.custom_total_bags);
		const child_sum = get_child_bag_sum(frm);

		if (!total_bags || !child_sum) return;

		if (child_sum !== total_bags) {
			frappe.throw(
				__("Sum of No. of Bags ({0}) must equal Total Bags ({1}).", [child_sum, total_bags])
			);
		}
	},

	before_submit(frm) {
		if (!kisan_customization.transaction_mode.is_kisan_custom(frm) || frm.doc.is_return) {
			return;
		}
		if (!has_required_quality_deduction_actuals(frm)) {
			frappe.msgprint({
				title: __("Deduction Details Required"),
				message: __(
					"Before submit, enter Actual greater than 0 for Moise, Damage and S/S in Deduction Details."
				),
				indicator: "red",
			});
			frappe.validated = false;
		}
	},
});

frappe.ui.form.on("Purchase Invoice Item", {
	rate(frm) {
		recalculate_all_bag_rows(frm);
		update_deduction_header_fields(frm);
	},

	qty(frm) {
		update_deduction_header_fields(frm);
	},

	custom_gross_weight_kg(frm, cdt, cdn) {
		sync_total_gross_weight_from_items(frm);
		recalculate_all_bag_rows(frm);
		update_deduction_header_fields(frm);
	},
});

function toggle_pi_item_weight_columns(frm, show) {
	if (!frm.fields_dict.items?.grid) {
		return;
	}
	const fields = ["custom_gross_weight_kg"];
	if (frm._pi_item_weight_kg_field) {
		fields.push(frm._pi_item_weight_kg_field);
	}
	if (frm._pi_item_weight_amount_field) {
		fields.push(frm._pi_item_weight_amount_field);
	}
	fields.forEach((fieldname) => {
		frm.fields_dict.items.grid.update_docfield_property(
			fieldname,
			"hidden",
			show ? 0 : 1
		);
	});
}

function toggle_pi_item_gross_weight_column(frm) {
	if (!frm.fields_dict.items?.grid) {
		return;
	}
	const show =
		kisan_customization.transaction_mode.is_kisan_custom(frm) && !cint(frm.doc.is_return);
	toggle_pi_item_weight_columns(frm, show);
	if (frm.fields_dict.custom_total_gross_weight) {
		frm.set_df_property(
			"custom_total_gross_weight",
			"read_only",
			show ? 1 : 0
		);
	}
	if (show) {
		sync_total_gross_weight_from_items(frm);
		sync_item_weight_deductions(frm);
	}
	frm.refresh_field("items");
}

function is_pi_commodity_item_row(frm, row) {
	const deductionItem = frm._kisan_deduction_item_code;
	if (deductionItem && row.item_code === deductionItem) {
		return false;
	}
	return true;
}

function bankers_round(val, precision = 0) {
	const num = flt(val);
	const factor = Math.pow(10, precision);
	const scaled = num * factor;
	const floorVal = Math.floor(scaled);
	const diff = scaled - floorVal;
	let rounded;
	if (Math.abs(diff - 0.5) < 1e-9) {
		rounded = floorVal % 2 === 0 ? floorVal : floorVal + 1;
	} else {
		rounded = Math.round(scaled);
	}
	return rounded / factor;
}

function sync_item_weight_deductions(frm) {
	if (frm.doc.is_return || !kisan_customization.transaction_mode.is_kisan_custom(frm)) {
		return;
	}
	const kgField = frm._pi_item_weight_kg_field;
	if (!kgField) {
		return;
	}
	const amountField = frm._pi_item_weight_amount_field;

	let total_kg = 0;
	let total_amount = 0;

	(frm.doc.items || []).forEach((row) => {
		if (!is_pi_commodity_item_row(frm, row)) {
			return;
		}
		const line_kg = flt(row.qty) * 100 - flt(row.custom_gross_weight_kg);
		const line_amount = flt((line_kg * flt(row.rate)) / 100, 2);

		row[kgField] = line_kg;
		if (amountField) {
			row[amountField] = line_amount;
		}

		total_kg += line_kg;
		total_amount += line_amount;
	});

	if (frm.fields_dict.custom_weight_deduction) {
		frm.set_value("custom_weight_deduction", total_kg);
	}
	if (frm.fields_dict.custom_weight_deduction_amount) {
		frm.set_value("custom_weight_deduction_amount", bankers_round(total_amount, 0));
	}
}

function load_kisan_pi_item_weight_config(frm) {
	frappe.call({
		method: "kisan_customization.purchase_invoice.deductions.get_pi_item_weight_deduction_fieldnames",
		callback(r) {
			frm._pi_item_weight_kg_field = r.message?.kg_field || "";
			frm._pi_item_weight_amount_field = r.message?.amount_field || "";
			toggle_pi_item_gross_weight_column(frm);
		},
	});
	frappe.call({
		method: "kisan_customization.purchase_invoice.deductions.get_kisan_deduction_item_code",
		callback(r) {
			frm._kisan_deduction_item_code = r.message || "";
			sync_item_weight_deductions(frm);
		},
	});
}

function sync_total_gross_weight_from_items(frm) {
	if (!kisan_customization.transaction_mode.is_kisan_custom(frm) || frm.doc.is_return) {
		return;
	}
	if (!frm.fields_dict.custom_total_gross_weight) {
		return;
	}
	const total = (frm.doc.items || []).reduce(
		(sum, row) => sum + flt(row.custom_gross_weight_kg),
		0
	);
	if (flt(frm.doc.custom_total_gross_weight) !== flt(total)) {
		frm.set_value("custom_total_gross_weight", total);
	}
}

kisan_customization.transaction_mode.init_kisan_purchase_invoice_ui = function (frm) {
	load_kisan_pi_item_weight_config(frm);
	load_bag_type_options(frm);
	if (frm.is_new() && !frm.doc.is_return && !frm.doc.custom_bag_details?.length) {
		load_default_bag_rows(frm);
	}
};

frappe.ui.form.on("Purchase Invoice Bag Detail", {
	bag_type(frm, cdt, cdn) {
		set_bag_charges_from_master(frm, cdt, cdn);
	},

	no_of_bags(frm, cdt, cdn) {
		if (!flt(frm.doc.custom_total_bags)) {
			frappe.msgprint({
				title: __("Total Bags Required"),
				message: __("Please enter Total Bags first, then enter No. of Bags in Bag Details."),
				indicator: "orange",
			});
			frappe.model.set_value(cdt, cdn, "no_of_bags", 0);
			return;
		}

		if (!validate_bag_count(frm, cdt, cdn)) return;

		calculate_bag_row(frm, cdt, cdn);
	},

	custom_bag_details_remove(frm) {
		recalculate_all_bag_rows(frm);
	},
});

function add_post_submit_buttons(frm) {
	if (frm.doc.docstatus !== 1 || frm.doc.is_return) return;
	if (!kisan_customization.transaction_mode.is_kisan_custom(frm)) return;

	const add_debit_note_buttons = (debitNoteName) => {
		if (debitNoteName) {
			frm.add_custom_button(__("View Debit Note"), () => {
				frappe.set_route("Form", "Purchase Invoice", debitNoteName);
			});
			return;
		}
		frm.add_custom_button(__("Debit Note"), () => make_kisan_debit_note(frm));
	};

	frappe.call({
		method: "kisan_customization.purchase_invoice.debit_note.get_debit_note_for_purchase_invoice",
		args: { purchase_invoice: frm.doc.name },
		callback(r) {
			const debitNoteName = r.message;

			if (!frm.doc.custom_broker) {
				add_debit_note_buttons(debitNoteName);
				return;
			}

			frappe.db.get_value(
				"Broker Commission",
				{ purchase_invoice: frm.doc.name, docstatus: 1 },
				"name",
				(bc) => {
					if (bc?.name) {
						frm.add_custom_button(__("Broker Commission"), () => {
							frappe.set_route("Form", "Broker Commission", bc.name);
						});
					}
					add_debit_note_buttons(debitNoteName);
				}
			);
		},
	});
}

function make_kisan_debit_note(frm) {
	frappe.call({
		method: "kisan_customization.purchase_invoice.debit_note.create_and_submit_debit_note",
		args: { purchase_invoice: frm.doc.name },
		freeze: true,
		freeze_message: __("Creating Debit Note..."),
		callback(r) {
			if (!r.message?.name) {
				return;
			}
			const debit_note = r.message.name;
			frappe.msgprint({
				title: __("Success"),
				message: __("Successfully Created Debit Note {0}", [
					frappe.utils.get_form_link("Purchase Invoice", debit_note, true),
				]),
				indicator: "green",
			});
			frm.reload_doc();
		},
	});
}

const SUPPLIER_INVOICE_AMOUNT_TOLERANCE = 1;

function validate_supplier_invoice_amount_client(frm) {
	if (frm.doc.is_return || !frm.fields_dict.custom_supplier_invoice_amount) {
		return;
	}

	const supplier_amount = flt(frm.doc.custom_supplier_invoice_amount);
	if (supplier_amount <= 0) {
		frappe.throw(__("Supplier Invoice Amount must be greater than 0."));
	}

	let our_amount = flt(frm.doc.rounded_total);
	if (!our_amount) {
		our_amount = Math.round(flt(frm.doc.grand_total) || 0);
	}
	if (our_amount <= supplier_amount) {
		return;
	}
	if (flt(our_amount - supplier_amount) > SUPPLIER_INVOICE_AMOUNT_TOLERANCE) {
		frappe.throw(
			__(
				"Rounded Total ({0}) cannot be greater than Supplier Invoice Amount ({1}) by more than {2}.",
				[
					format_currency(our_amount, frm.doc.currency),
					format_currency(supplier_amount, frm.doc.currency),
					format_currency(SUPPLIER_INVOICE_AMOUNT_TOLERANCE, frm.doc.currency),
				]
			)
		);
	}
}

function style_deduction_section_button(frm) {
	if (
		frm.doc.is_return ||
		!kisan_customization.transaction_mode.is_kisan_custom(frm)
	) {
		return;
	}
	const field = frm.fields_dict.custom_deducation;
	if (!field?.$wrapper?.length) {
		return;
	}
	field.$wrapper.find("button.btn").removeClass("btn-default").addClass("btn-primary");
}

function can_show_deduction_button(frm) {
	if (frm.doc.is_return) {
		return false;
	}

	const total_bags = flt(frm.doc.custom_total_bags);
	const child_sum = get_child_bag_sum(frm);
	return (
		total_bags > 0 &&
		flt(frm.doc.custom_total_gross_weight) > 0 &&
		child_sum === total_bags
	);
}

const REQUIRED_SUBMIT_DEDUCTIONS = ["Moise", "Damage", "S/S"];

function deduction_type_base(name) {
	return (name || "").split(" (")[0].trim();
}

function has_required_quality_deduction_actuals(frm) {
	const found = new Set();
	(frm.doc.custom_deductions || []).forEach((row) => {
		const base = deduction_type_base(row.deduction_type_name);
		if (REQUIRED_SUBMIT_DEDUCTIONS.includes(base) && flt(row.actual) > 0) {
			found.add(base);
		}
	});
	return REQUIRED_SUBMIT_DEDUCTIONS.every((name) => found.has(name));
}

function toggle_kisan_submit_button(frm) {
	if (
		!kisan_customization.transaction_mode.is_kisan_custom(frm) ||
		frm.doc.is_return ||
		cint(frm.doc.docstatus) !== 0
	) {
		return;
	}
	const show = has_required_quality_deduction_actuals(frm);
	const $submit = frm.page?.menu?.find('[data-label="Submit"]');
	if ($submit?.length) {
		$submit.parent().toggle(show);
	}
}

function has_item_gross_over_invoice_qty(frm) {
	return (frm.doc.items || []).some((row) => {
		const invoice_kg = flt(row.qty) * 100;
		const gross = flt(row.custom_gross_weight_kg);
		return invoice_kg > 0 && gross > invoice_kg;
	});
}

function get_child_bag_sum(frm) {
	return (frm.doc.custom_bag_details || []).reduce((sum, row) => sum + flt(row.no_of_bags), 0);
}

function validate_bag_count(frm, cdt, cdn) {
	const total_bags = flt(frm.doc.custom_total_bags);
	if (!total_bags) return true;

	let child_sum = get_child_bag_sum(frm);

	if (cdt && cdn) {
		const current = flt(locals[cdt][cdn].no_of_bags);
		const saved = flt((frm.doc.custom_bag_details || []).find((r) => r.name === cdn)?.no_of_bags);
		child_sum = child_sum - saved + current;
	}

	if (child_sum > total_bags) {
		frappe.msgprint({
			title: __("Bag Count Exceeded"),
			message: __("Sum of No. of Bags ({0}) cannot be greater than Total Bags ({1}).", [
				child_sum,
				total_bags,
			]),
			indicator: "red",
		});
		if (cdt && cdn) frappe.model.set_value(cdt, cdn, "no_of_bags", 0);
		return false;
	}

	if (child_sum < total_bags && cdt && cdn) {
		frappe.show_alert({
			message: __("Remaining bags to assign: {0}", [total_bags - child_sum]),
			indicator: "orange",
		});
	}

	return true;
}

function get_master_bag_charges(frm, bagType) {
	return flt(frm._kisan_bag_charges_by_type?.[bagType]);
}

function apply_jute_charges_rule(row, bags, grossKg, frm) {
	if ((row.bag_type || "").trim().toLowerCase() !== "jute") {
		return flt(row.charges);
	}
	const base = get_master_bag_charges(frm, "jute") || flt(row.charges);
	if (!bags) {
		return base;
	}
	if (flt(grossKg) / bags > 65) {
		return 1;
	}
	return base;
}

function calculate_bag_row(frm, cdt, cdn) {
	const row = locals[cdt][cdn];
	const total_bags = flt(frm.doc.custom_total_bags);
	const total_gross = flt(frm.doc.custom_total_gross_weight);
	const average_weight = total_bags ? total_gross / total_bags : 0;

	const bags = flt(row.no_of_bags);
	const gross = bags * average_weight;
	const charges = apply_jute_charges_rule(row, bags, gross, frm);
	const deduct = bags * charges;
	const arrival = Math.max(0, gross - deduct);

	Promise.all([
		frappe.model.set_value(cdt, cdn, "charges", charges),
		frappe.model.set_value(cdt, cdn, "deduct_weight_kg", deduct),
		frappe.model.set_value(cdt, cdn, "gross_weight_kg", gross),
		frappe.model.set_value(cdt, cdn, "arrival_qty_kg", arrival),
	]).then(() => update_arrival_total(frm));
}

function recalculate_all_bag_rows(frm) {
	(frm.doc.custom_bag_details || []).forEach((row) => {
		calculate_bag_row(frm, row.doctype, row.name);
	});
	update_arrival_total(frm);
}

function get_pi_avg_rate(frm) {
	let total_gross = 0;
	let weighted_sum = 0;

	(frm.doc.items || []).forEach((row) => {
		const gross = flt(row.custom_gross_weight_kg);
		const rate = flt(row.rate);
		if (gross > 0 && rate > 0) {
			total_gross += gross;
			weighted_sum += gross * rate;
		}
	});

	if (total_gross) {
		return weighted_sum / total_gross;
	}

	const rates = (frm.doc.items || []).map((row) => flt(row.rate)).filter((rate) => rate);
	if (!rates.length) {
		return 0;
	}
	return rates.reduce((sum, rate) => sum + rate, 0) / rates.length;
}

function update_deduction_header_fields(frm) {
	if (frm.doc.is_return) {
		return;
	}

	const gross = flt(frm.doc.custom_total_gross_weight);
	const arrival = flt(frm.doc.custom_total_arrival_weight);
	const bag_deduction = Math.max(0, gross - arrival);
	const avg_rate = get_pi_avg_rate(frm);
	const is_kisan = kisan_customization.transaction_mode.is_kisan_custom(frm);
	const bag_amount = is_kisan
		? bankers_round((bag_deduction * avg_rate) / 100, 0)
		: flt((bag_deduction * avg_rate) / 100, 2);

	if (frm.fields_dict.custom_bag_deduction) {
		frm.set_value("custom_bag_deduction", bag_deduction);
	}
	if (frm.fields_dict.custom_bag_deduction_amount) {
		frm.set_value("custom_bag_deduction_amount", bag_amount);
	}

	sync_item_weight_deductions(frm);

	if (frm.fields_dict.custom_weight_deduction_amount) {
		kisan_customization.broker_commission.calculate(frm);
		return;
	}

	kisan_customization.broker_commission.calculate(frm);
}

function update_arrival_total(frm) {
	const total_arrival = (frm.doc.custom_bag_details || []).reduce(
		(sum, row) => sum + flt(row.arrival_qty_kg),
		0
	);
	frm.set_value("custom_total_arrival_weight", total_arrival).then(() => {
		update_deduction_header_fields(frm);
	});
}

function load_bag_type_options(frm) {
	frappe.call({
		method: "kisan_customization.purchase_invoice.bags.get_bag_type_options",
		callback(r) {
			if (!r.message?.length) return;

			frm._kisan_bag_charges_by_type = {};
			r.message.forEach((row) => {
				frm._kisan_bag_charges_by_type[row.bag_type] = flt(row.charges);
			});

			const options = r.message.map((row) => row.bag_type).join("\n");
			if (frm.fields_dict.custom_bag_details?.grid) {
				frm.fields_dict.custom_bag_details.grid.update_docfield_property(
					"bag_type",
					"options",
					options
				);
			}
		},
	});
}

function load_default_bag_rows(frm) {
	frappe.call({
		method: "kisan_customization.purchase_invoice.bags.get_bag_type_options",
		callback(r) {
			if (!r.message?.length) return;

			r.message.forEach((bag) => {
				const row = frm.add_child("custom_bag_details");
				row.bag_type = bag.bag_type;
				row.charges = bag.charges;
			});
			frm.refresh_field("custom_bag_details");
		},
	});
}

function set_bag_charges_from_master(frm, cdt, cdn) {
	const row = locals[cdt][cdn];
	if (!row.bag_type) return;

	frappe.call({
		method: "kisan_customization.purchase_invoice.bags.get_bag_charges",
		args: { bag_type: row.bag_type },
		callback(r) {
			frappe.model.set_value(cdt, cdn, "charges", flt(r.message));
			calculate_bag_row(frm, cdt, cdn);
		},
	});
}


const AUTO_CALC_MODES = new Set(["formula", "direct"]);

function get_existing_deduction_total(frm) {
	const child_rows = frm.doc.custom_deductions || [];
	if (child_rows.length) {
		return child_rows.reduce((sum, row) => sum + flt(row.amount), 0);
	}

	return (frm.doc.taxes || [])
		.filter((t) => t.add_deduct_tax === "Deduct" && flt(t.tax_amount) > 0)
		.reduce((sum, t) => sum + flt(t.tax_amount), 0);
}

function open_deductions_dialog(frm) {
	if (!can_show_deduction_button(frm)) {
		const total_bags = flt(frm.doc.custom_total_bags);
		const child_sum = get_child_bag_sum(frm);
		let message = __("Please enter Total Bags and Total Gross Weight, and distribute all bags in Bag Details.");

		if (total_bags && child_sum !== total_bags) {
			message = __("Sum of No. of Bags ({0}) must equal Total Bags ({1}).", [child_sum, total_bags]);
		}

		frappe.msgprint({
			title: __("Bag & Weight Required"),
			message,
			indicator: "orange",
		});
		return;
	}

	frappe.call({
		method: "kisan_customization.purchase_invoice.deductions.get_deduction_data",
		args: { purchase_invoice: frm.doc.name },
		freeze: true,
		callback(r) {
			if (!r.message?.length) {
				frappe.msgprint(__("No active Deduction Types found for this company."));
				return;
			}
			show_deductions_dialog(frm, r.message);
		},
	});
}

function show_deductions_dialog(frm, deductions) {
	const currency = frm.doc.currency || frappe.defaults.get_default("currency");
	const is_submitted = frm.doc.docstatus === 1;

	const dialog = new frappe.ui.Dialog({
		title: __("Purchase Deductions"),
		size: "extra-large",
		fields: [],
		primary_action_label: __("Apply Deductions"),
		primary_action() {
			if (is_submitted) return;
			apply_deductions(dialog, frm);
		},
	});

	dialog.$wrapper.addClass("kisan-deduction-dialog");
	dialog.$body.addClass("kisan-deduction-body").html(build_deductions_html(deductions, frm, currency));

	dialog.$wrapper.on("shown.bs.modal", () => {
		dialog._frm = frm;
		bind_deduction_events(dialog, frm, currency);
		update_deduction_summary(dialog, currency);
		if (is_submitted) {
			set_deduction_dialog_readonly(dialog);
		}
	});

	dialog.show();
}

function set_deduction_dialog_readonly(dialog) {
	dialog.disable_primary_action();
	dialog.$body.find("input:not(#kd-search), button").prop("disabled", true);
}

function build_deductions_html(deductions, frm, currency) {
	const netAmount = flt(deductions[0]?.net_amount);
	const totalBags = flt(frm.doc.custom_total_bags || deductions[0]?.total_bags);
	const totalGrossWeight = flt(frm.doc.custom_total_gross_weight || deductions[0]?.total_gross_weight);

	return `
		<style>${get_deduction_styles()}</style>
		<div class="kd-wrap">
			<div class="kd-header">
				<div class="kd-header-row">
					<div>
						<p class="kd-title">${__("Deduction Entry")}</p>
						<p class="kd-sub">${frappe.utils.escape_html(frm.doc.name)} &bull; ${frappe.utils.escape_html(frm.doc.supplier_name || frm.doc.supplier || "")}</p>
					</div>
					<div class="kd-total-box">
						<div class="kd-total-lbl">${__("Total Deduction")}</div>
						<div class="kd-total-amt" id="kd-total">${format_currency(0, currency)}</div>
					</div>
				</div>
				<div class="kd-stats">
					<div class="kd-stat"><b id="kd-active">0</b>${__("Active")}</div>
					<div class="kd-stat"><b>${deductions.length}</b>${__("Types")}</div>
					<div class="kd-stat"><b>${format_currency(netAmount, currency)}</b>${__("Net Amount")}</div>
					<div class="kd-stat"><b>${totalBags || 0}</b>${__("Total Bags")}</div>
					<div class="kd-stat"><b>${totalGrossWeight || 0}</b>${__("Gross Weight")}</div>
				</div>
			</div>
			<div class="kd-toolbar">
				<div class="kd-search-wrap"><i class="fa fa-search"></i>
					<input class="kd-search" id="kd-search" type="text" placeholder="${__("Search deduction type...")}">
				</div>
				<button type="button" class="kd-clear" id="kd-clear">${__("Clear Manual")}</button>
			</div>
			<div class="kd-list">${build_deduction_rows(deductions, currency)}</div>
			<div class="kd-footer">
				<strong>${__("Damage")}:</strong> ${__("difference × charges × total_gross_weight / 100")} &nbsp;|&nbsp;
				<strong>${__("S/S / Moise")}:</strong> ${__("difference × arrival wt × item_rate / 100")} &nbsp;|&nbsp;
				<strong>${__("Others")}:</strong> ${__("arrival wt × item_rate / 100")}
			</div>
		</div>`;
}

function build_bag_detail_html(row) {
	if (!row.bag_type) {
		return "";
	}

	const no_of_bags = flt(row.no_of_bags ?? row.total_bags);
	const arrival_kg = flt(row.total_arrival_weight);
	if (!no_of_bags && !arrival_kg) {
		return "";
	}

	const bag_label = frappe.utils.escape_html(row.bag_type);
	const parts = [`${bag_label} × ${no_of_bags || 0}`];
	if (arrival_kg) {
		parts.push(`${__("Arrival Wt")}: ${arrival_kg} kg`);
	}
	if (flt(row.item_rate)) {
		parts.push(`${__("Rate")}: ${flt(row.item_rate)}`);
	}

	return `<p class="kd-bag-detail">(${parts.join(" &bull; ")})</p>`;
}

function build_deduction_rows(deductions, currency) {
	const symbol = typeof get_currency_symbol === "function" ? get_currency_symbol(currency) : currency;

	return deductions
		.map((row, idx) => {
			const abbr = get_deduction_abbr(row.deduction_type_name);
			const active = flt(row.amount) > 0 ? "active" : "";
			const search_key = frappe.utils.escape_html((row.deduction_type_name || "").toLowerCase());
			const data = frappe.utils.escape_html(
				JSON.stringify({
					deduction_type: row.deduction_type,
					qty_deducation: row.qty_deducation ? 1 : 0,
					calculation_mode: row.calculation_mode,
					bag_type: row.bag_type || "",
					no_of_bags: flt(row.no_of_bags),
					bag_line_key: row.bag_line_key || "",
					is_bag_deduction: row.is_bag_deduction ? 1 : 0,
					is_weight_deduction: row.is_weight_deduction ? 1 : 0,
				})
			);

			if (row.is_bag_deduction) {
				return build_bag_deduction_row(row, idx, abbr, active, search_key, data, currency);
			}

			if (row.is_weight_deduction) {
				return build_weight_deduction_row(row, idx, abbr, active, search_key, data, currency);
			}

			if (row.qty_deducation) {
				return build_qty_deducation_row(row, idx, abbr, active, search_key, data, currency);
			}

			if (AUTO_CALC_MODES.has(row.calculation_mode)) {
				return build_auto_calc_row(row, idx, abbr, active, search_key, data, currency);
			}

			return build_manual_row(row, idx, abbr, active, search_key, data, symbol, currency);
		})
		.join("");
}

function build_qty_deducation_row(row, idx, abbr, active, search_key, data, currency) {
	const formula = row.formula
		? `<p class="kd-formula">${frappe.utils.escape_html(row.formula)}</p>`
		: "";

	return `
		<div class="kd-row ${active} kd-row-qty" data-search="${search_key}" data-row='${data}'>
			<div class="kd-badge b${idx % 9}">${frappe.utils.escape_html(abbr)}</div>
			<div class="kd-info">
				<p class="kd-name">${frappe.utils.escape_html(row.deduction_type_name)}</p>
				<p class="kd-acct">${frappe.utils.escape_html(row.related_account || "")}</p>
				${formula}
				${build_bag_detail_html(row)}
			</div>
			<div class="kd-qty-fields">
				<div class="kd-field">
					<label>${__("Actual")}</label>
					<input type="number" class="kd-input deduction-actual" value="${flt(row.actual) || ""}" min="0" step="0.01" placeholder="0">
				</div>
				<div class="kd-field kd-readonly">
					<label>${__("Required Value")}</label>
					<input type="text" class="kd-input deduction-required" value="${flt(row.required_value)}" readonly>
				</div>
				<div class="kd-field kd-readonly">
					<label>${__("Difference")}</label>
					<input type="text" class="kd-input deduction-diff" value="${flt(row.difference)}" readonly>
				</div>
				<div class="kd-field kd-readonly kd-amount-field">
					<label>${__("Amount")}</label>
					<input type="text" class="kd-input deduction-amount" value="${format_currency(flt(row.amount), currency)}" readonly>
				</div>
			</div>
		</div>`;
}

function build_auto_calc_row(row, idx, abbr, active, search_key, data, currency) {
	return `
		<div class="kd-row ${active} kd-row-auto" data-search="${search_key}" data-row='${data}' data-amount="${flt(row.amount)}">
			<div class="kd-badge b${idx % 9}">${frappe.utils.escape_html(abbr)}</div>
			<div class="kd-info">
				<p class="kd-name">${frappe.utils.escape_html(row.deduction_type_name)}</p>
				<p class="kd-acct">${frappe.utils.escape_html(row.related_account || "")}</p>
				<p class="kd-formula">${frappe.utils.escape_html(row.formula || "")}</p>
				${build_bag_detail_html(row)}
			</div>
			<div class="kd-auto-amount">
				<label>${__("Amount")}</label>
				<div class="kd-auto-value">${format_currency(flt(row.amount), currency)}</div>
			</div>
		</div>`;
}

function build_bag_deduction_row(row, idx, abbr, active, search_key, data, currency) {
	const formula =
		row.formula ||
		`${flt(row.weight_deduction_kg)} × ${flt(row.item_rate)} / 100`;

	return `
		<div class="kd-row ${active} kd-row-auto kd-row-bag" data-search="${search_key}" data-row='${data}' data-amount="${flt(row.amount)}">
			<div class="kd-badge b${idx % 9}">${frappe.utils.escape_html(abbr)}</div>
			<div class="kd-info">
				<p class="kd-name">${frappe.utils.escape_html(row.deduction_type_name)}</p>
				<p class="kd-acct">${frappe.utils.escape_html(row.related_account || "")}</p>
				<p class="kd-formula">${frappe.utils.escape_html(formula)}</p>
				<p class="kd-formula">${__("Bag Deduction")}: ${flt(row.weight_deduction_kg)} kg &nbsp;|&nbsp; ${__("Avg. Rate")}: ${flt(row.item_rate)} &nbsp;|&nbsp; ${__("Amount")}: ${flt(row.weight_deduction_kg)} × ${flt(row.item_rate)} / 100</p>
			</div>
			<div class="kd-auto-amount">
				<label>${__("Amount")}</label>
				<div class="kd-auto-value">${format_currency(flt(row.amount), currency)}</div>
			</div>
		</div>`;
}

function build_weight_deduction_row(row, idx, abbr, active, search_key, data, currency) {
	const formula =
		row.formula ||
		`${flt(row.weight_deduction_kg)} × ${flt(row.item_rate)} / 100`;

	return `
		<div class="kd-row ${active} kd-row-auto kd-row-weight" data-search="${search_key}" data-row='${data}' data-amount="${flt(row.amount)}">
			<div class="kd-badge b${idx % 9}">${frappe.utils.escape_html(abbr)}</div>
			<div class="kd-info">
				<p class="kd-name">${frappe.utils.escape_html(row.deduction_type_name)}</p>
				<p class="kd-acct">${frappe.utils.escape_html(row.related_account || "")}</p>
				<p class="kd-formula">${frappe.utils.escape_html(formula)}</p>
				<p class="kd-formula">${__("Weight Deduction")}: ${flt(row.weight_deduction_kg)} kg &nbsp;|&nbsp; ${__("Avg. Rate")}: ${flt(row.item_rate)}</p>
			</div>
			<div class="kd-auto-amount">
				<label>${__("Amount")}</label>
				<div class="kd-auto-value">${format_currency(flt(row.amount), currency)}</div>
			</div>
		</div>`;
}

function build_manual_row(row, idx, abbr, active, search_key, data, symbol, currency) {
	return `
		<div class="kd-row ${active} kd-row-manual" data-search="${search_key}" data-row='${data}'>
			<div class="kd-badge b${idx % 9}">${frappe.utils.escape_html(abbr)}</div>
			<div class="kd-info">
				<p class="kd-name">${frappe.utils.escape_html(row.deduction_type_name)}</p>
				<p class="kd-acct">${frappe.utils.escape_html(row.related_account || "")}</p>
			</div>
			<div class="kd-input-wrap">
				<span class="kd-sym">${frappe.utils.escape_html(symbol)}</span>
				<input type="number" class="kd-input deduction-amount-input" value="${flt(row.amount) || ""}" min="0" step="0.01" placeholder="0.00">
			</div>
		</div>`;
}

function bind_deduction_events(dialog, frm, currency) {
	const $body = dialog.$body;

	$body.on("input", ".deduction-actual", function () {
		recalculate_qty_row($(this).closest(".kd-row"), frm, currency);
		update_deduction_summary(dialog, currency);
	});

	$body.on("input", ".deduction-amount-input", function () {
		const $row = $(this).closest(".kd-row");
		flt($(this).val()) > 0 ? $row.addClass("active") : $row.removeClass("active");
		update_deduction_summary(dialog, currency);
	});

	$body.find("#kd-search").on("input", function () {
		const q = $(this).val().toLowerCase().trim();
		$body.find(".kd-row").each(function () {
			$(this).toggleClass("hide", q && !($(this).attr("data-search") || "").includes(q));
		});
	});

	$body.find("#kd-clear").on("click", function () {
		$body.find(".deduction-actual").val("");
		$body.find(".deduction-amount-input").val("");
		$body.find(".deduction-diff").val("0");
		$body.find(".deduction-amount").val(format_currency(0, currency));
		$body.find(".kd-row-manual, .kd-row-qty").removeClass("active");
		update_deduction_summary(dialog, currency);
	});
}

function deduction_bag_args(rowData) {
	return {
		bag_type: rowData.bag_type || null,
		no_of_bags: flt(rowData.no_of_bags) || null,
		bag_line_key: rowData.bag_line_key || null,
	};
}

function recalculate_qty_row($row, frm, currency) {
	const rowData = JSON.parse($row.attr("data-row") || "{}");
	const actual = flt($row.find(".deduction-actual").val());

	frappe.call({
		method: "kisan_customization.purchase_invoice.deductions.calculate_deduction_preview",
		args: {
			purchase_invoice: frm.doc.name,
			deduction_type: rowData.deduction_type,
			actual,
			...deduction_bag_args(rowData),
		},
		callback(r) {
			if (!r.message) return;
			$row.find(".deduction-required").val(r.message.required_value);
			$row.find(".deduction-diff").val(r.message.difference);
			$row.find(".deduction-amount").val(format_currency(r.message.amount, currency));
			if (r.message.formula) {
				let $formula = $row.find(".kd-formula");
				if (!$formula.length) {
					$row.find(".kd-info").append(`<p class="kd-formula">${frappe.utils.escape_html(r.message.formula)}</p>`);
				} else {
					$formula.text(r.message.formula);
				}
			}
			r.message.amount > 0 ? $row.addClass("active") : $row.removeClass("active");
		},
	});
}

function get_row_amount($row) {
	if ($row.hasClass("kd-row-auto") || $row.hasClass("kd-row-weight") || $row.hasClass("kd-row-bag")) {
		return flt($row.attr("data-amount"));
	}
	if ($row.hasClass("kd-row-qty")) {
		const txt = $row.find(".deduction-amount").val() || "";
		return flt(txt.replace(/[^\d.-]/g, ""));
	}
	return flt($row.find(".deduction-amount-input").val());
}

function update_deduction_summary(dialog, currency) {
	const $body = dialog.$body;
	let total = 0;
	let active = 0;

	$body.find(".kd-row:not(.hide)").each(function () {
		const amount = get_row_amount($(this));
		if (amount > 0) {
			total += amount;
			active++;
		}
	});

	$body.find("#kd-total").text(format_currency(total, currency));
	$body.find("#kd-active").text(active);
}

function apply_deductions(dialog, frm) {
	const deductions = [];

	dialog.$body.find(".kd-row").each(function () {
		const $row = $(this);
		const rowData = JSON.parse($row.attr("data-row") || "{}");

		if (rowData.is_bag_deduction || rowData.is_weight_deduction) {
			return;
		}

		const bag_args = deduction_bag_args(rowData);

		if (rowData.qty_deducation) {
			deductions.push({
				deduction_type: rowData.deduction_type,
				qty_deducation: 1,
				actual: flt($row.find(".deduction-actual").val()),
				bag_type: bag_args.bag_type || "",
				no_of_bags: flt(rowData.no_of_bags),
				bag_line_key: bag_args.bag_line_key || "",
			});
		} else if (AUTO_CALC_MODES.has(rowData.calculation_mode)) {
			deductions.push({
				deduction_type: rowData.deduction_type,
				calculation_mode: rowData.calculation_mode,
				bag_type: bag_args.bag_type || "",
				no_of_bags: flt(rowData.no_of_bags),
				bag_line_key: bag_args.bag_line_key || "",
			});
		} else {
			deductions.push({
				deduction_type: rowData.deduction_type,
				qty_deducation: 0,
				amount: flt($row.find(".deduction-amount-input").val()),
			});
		}
	});

	frappe.call({
		method: "kisan_customization.purchase_invoice.deductions.apply_deductions",
		args: { purchase_invoice: frm.doc.name, deductions: JSON.stringify(deductions) },
		freeze: true,
		freeze_message: __("Applying deductions..."),
		callback(response) {
			if (response.exc) return;
			dialog.hide();
			frm.reload_doc().then(() => {
				frappe.show_alert({ message: __("Deductions applied successfully"), indicator: "green" });
			});
		},
	});
}

function get_deduction_abbr(name) {
	if (!name) return "?";
	const parts = name.trim().split(/[\s\/]+/);
	return parts.length >= 2 ? (parts[0][0] + parts[1][0]).toUpperCase() : name.substring(0, 2).toUpperCase();
}

function get_deduction_styles() {
	return `
		.kisan-deduction-body{padding:0!important;background:#f4f6f8}
		.kd-header{background:linear-gradient(135deg,#14532d,#166534 40%,#22c55e);color:#fff;padding:18px 20px}
		.kd-header-row{display:flex;justify-content:space-between;gap:12px}
		.kd-title{font-size:17px;font-weight:700;margin:0 0 3px}
		.kd-sub{font-size:12px;opacity:.85;margin:0}
		.kd-total-box{background:rgba(255,255,255,.15);border:1px solid rgba(255,255,255,.3);border-radius:10px;padding:8px 14px;text-align:right;min-width:130px}
		.kd-total-lbl{font-size:10px;text-transform:uppercase;opacity:.8}
		.kd-total-amt{font-size:20px;font-weight:700}
		.kd-stats{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}
		.kd-stat{flex:1;min-width:90px;background:rgba(255,255,255,.12);border-radius:8px;padding:7px 10px;font-size:11px}
		.kd-stat b{display:block;font-size:15px}
		.kd-toolbar{display:flex;gap:8px;padding:10px 14px;background:#fff;border-bottom:1px solid #d1d8dd}
		.kd-search{flex:1;padding:7px 12px 7px 34px;border:1px solid #d1d8dd;border-radius:8px;font-size:13px;outline:none}
		.kd-search-wrap{flex:1;position:relative}.kd-search-wrap .fa{position:absolute;left:11px;top:10px;color:#888}
		.kd-clear{padding:7px 12px;border:1px solid #d1d8dd;border-radius:8px;background:#fff;cursor:pointer;font-size:12px}
		.kd-list{max-height:420px;overflow-y:auto;padding:10px 14px}
		.kd-row{display:flex;align-items:center;gap:10px;background:#fff;border:1.5px solid #d1d8dd;border-radius:10px;padding:10px 12px;margin-bottom:8px}
		.kd-row.active{border-color:#22c55e;background:#f0fdf4}
		.kd-row.hide{display:none}
		.kd-badge{width:36px;height:36px;border-radius:9px;color:#fff;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;flex-shrink:0}
		.kd-info{flex:1;min-width:0}.kd-name{font-weight:600;margin:0 0 2px}.kd-acct{font-size:11px;color:#6b7280;margin:0}
		.kd-formula{font-size:11px;color:#166534;margin:4px 0 0;font-weight:600}
		.kd-bag-detail{font-size:11px;color:#475569;margin:2px 0 0;font-weight:500}
		.kd-input-wrap{display:flex;border:1.5px solid #d1d8dd;border-radius:8px;overflow:hidden;width:140px;flex-shrink:0;background:#fff}
		.kd-sym{padding:0 8px;background:#f0fdf4;color:#166534;font-weight:700;display:flex;align-items:center;border-right:1px solid #d1d8dd}
		.kd-input{border:none!important;box-shadow:none!important;text-align:right;font-weight:600!important;font-size:13px!important;padding:6px 8px!important;width:100%;outline:none}
		.kd-qty-fields{display:flex;gap:8px;flex-shrink:0;align-items:flex-end}
		.kd-field{display:flex;flex-direction:column;gap:2px}
		.kd-field label{font-size:10px;color:#6b7280;text-transform:uppercase;font-weight:600}
		.kd-field .kd-input{width:80px;border:1.5px solid #d1d8dd!important;border-radius:6px!important;padding:5px 6px!important;text-align:right}
		.kd-readonly .kd-input{background:#f9fafb;color:#374151}
		.kd-amount-field .kd-input{width:100px;font-weight:700!important;color:#166534}
		.kd-auto-amount{text-align:right;flex-shrink:0}
		.kd-auto-amount label{font-size:10px;color:#6b7280;text-transform:uppercase;font-weight:600;display:block;margin-bottom:2px}
		.kd-auto-value{font-size:16px;font-weight:700;color:#166534;min-width:100px}
		.kd-footer{padding:10px 14px;background:#fff;border-top:1px solid #d1d8dd;font-size:11px;color:#6b7280;line-height:1.6}
		.b0{background:linear-gradient(135deg,#14532d,#22c55e)}.b1{background:linear-gradient(135deg,#7f1d1d,#ef4444)}
		.b2{background:linear-gradient(135deg,#1e3a8a,#3b82f6)}.b3{background:linear-gradient(135deg,#78350f,#f59e0b)}
		.b4{background:linear-gradient(135deg,#581c87,#a855f7)}.b5{background:linear-gradient(135deg,#134e4a,#14b8a6)}
		.b6{background:linear-gradient(135deg,#44403c,#78716c)}.b7{background:linear-gradient(135deg,#881337,#f43f5e)}
		.b8{background:linear-gradient(135deg,#312e81,#6366f1)}`;
}


