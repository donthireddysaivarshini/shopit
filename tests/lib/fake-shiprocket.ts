/** Answers like Shiprocket (apidocs.shiprocket.in, 30 Dec 2026), with a wallet that counts what was charged. */
export class FakeShiprocket {
  orders = new Map<string, { id: number; awb: string | null }>();
  charged = 0;
  logins = 0;
  sent: { path: string; body: Record<string, unknown> }[] = [];
  /** What goes wrong next. */
  assign: "ok" | "timeout-after" | "timeout-before" | "no-courier" | "wallet" = "ok";
  readable = true;
  tokenValid = true;
  password = "right";
  couriers: unknown[] | null = [{ courier_company_id: 1, courier_name: "Slow", cod: 0, estimated_delivery_days: "6" }, { courier_company_id: 2, courier_name: "Fast", cod: 1, estimated_delivery_days: "3" }];
  tracking: unknown = { track_status: 0, error: "Aahh! There is no activities found in our DB." };
  down = false;

  fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    if (url.host !== "apiv2.shiprocket.in") throw new Error(`Unexpected call: ${url.host}`);
    if (this.down) throw new TypeError("fetch failed");
    const path = url.pathname.replace("/v1/external", "");
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    this.sent.push({ path, body });
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (path === "/auth/login") {
      this.logins += 1;
      this.tokenValid = true;
      return body.password === this.password ? json({ token: `t${this.logins}` }) : json({ message: "Invalid email and password combination", status_code: 400 }, 400);
    }
    if (!this.tokenValid) return json({ message: "unauthorized request", status_code: 401 }, 401);
    if (path === "/settings/company/pickup") return json({ data: { shipping_address: [{ pickup_location: "Home", name: "Vana", address: "5 Mill Rd", address_2: "", city: "Bengaluru", state: "Karnataka", phone: "9876500000", pin_code: "560001", is_primary_location: 1 }, { pickup_location: "Godown", pin_code: "400001", is_primary_location: 0 }] } });
    if (path === "/account/details/wallet-balance") return json({ data: { balance_amount: "42.50" } });
    if (path === "/courier/serviceability/") return this.couriers ? json({ status: 200, data: { available_courier_companies: this.couriers } }) : json({ message: "No Courier Serviceable", status: 404 }, 404);
    if (path === "/orders/create/adhoc" || path === "/orders/create/return") {
      const ref = String(body.order_id);
      const order = this.orders.get(ref) ?? { id: 7000 + this.orders.size, awb: null };
      this.orders.set(ref, order);
      return json({ order_id: order.id + 1, shipment_id: order.id, status: "NEW", status_code: 1, awb_code: "" });
    }
    const byId = (id: unknown) => [...this.orders.values()].find((o) => o.id === Number(id));
    if (path.startsWith("/shipments/")) {
      if (!this.readable) throw new TypeError("fetch failed");
      const order = byId(path.split("/")[2]);
      return json(order ? { data: { awb: order.awb, courier: order.awb ? "Fast" : null } } : {});
    }
    if (path === "/courier/assign/awb") {
      const order = byId(body.shipment_id)!;
      if (order.awb) return json({ message: `AWB is already assigned with awb - ${order.awb} and status - 1` }, 400);
      if (this.assign === "timeout-before") throw new DOMException("timed out", "TimeoutError");
      if (this.assign === "wallet") return json({ status_code: 350, message: "Please recharge your wallet." });
      if (this.assign === "no-courier") return json({ awb_assign_status: 0, response: { data: { awb_assign_error: "Pincode not covered" } } });
      this.charged += 1;
      order.awb = `AWB${order.id}`;
      if (this.assign === "timeout-after") throw new DOMException("timed out", "TimeoutError");
      return json({ awb_assign_status: 1, response: { data: { awb_code: order.awb, courier_name: "Fast" } } });
    }
    if (path === "/courier/generate/pickup") return json({ pickup_status: 1 });
    if (path === "/courier/generate/label") return json({ label_created: 1, label_url: "https://labels.test/1.pdf" });
    if (path.startsWith("/courier/track/awb/")) return json({ tracking_data: this.tracking });
    if (path === "/orders/cancel/shipment/awbs") return json({ message: "ok" });
    return json({ message: "not found" }, 404);
  };
}
