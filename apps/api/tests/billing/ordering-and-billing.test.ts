import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createPgliteTestDatabase } from '../../src/db/pglite-adapter.js';
import { runMigrations, type Database } from '../../src/db/database.js';
import { loadConfig } from '../../src/config/env.js';
import { createApp } from '../../src/app.js';
import { hashPassword } from '../../src/security/crypto.js';

describe('End-to-End B2B Ordering, GST PDF Invoicing, Payments, Dispatch & Returns Suite', () => {
  let db: Database;
  let app: ReturnType<typeof createApp>;
  let distToken: string;
  let dealerToken: string;
  let tenantId: string;
  let dealerId: string;
  let productId: string;

  beforeAll(async () => {
    db = await createPgliteTestDatabase();
    await runMigrations(db);

    const config = loadConfig({
      NODE_ENV: 'test',
      PORT: '5015',
      JWT_ACCESS_SECRET: 'ordering-billing-test-secret-key-at-least-32-chars-015',
      BCRYPT_ROUNDS: '4',
      RATE_LIMIT_AUTH_MAX: '500',
      RATE_LIMIT_API_MAX: '1000',
      CORS_ALLOWED_ORIGINS: 'https://app.example.com',
    });
    app = createApp({ db, config });

    const saHash = await hashPassword('SuperAdmin!2026#Secure', 4);
    await db.query(
      `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
       VALUES ('sa-bill@platform.test', 'Super Admin', '+919000000015', $1, TRUE, 'active')`,
      [saHash]
    );
    const saLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'sa-bill@platform.test', password: 'SuperAdmin!2026#Secure' })
      .expect(200);

    const tenantRes = await request(app)
      .post('/api/v1/platform/tenants')
      .set('Authorization', `Bearer ${saLogin.body.accessToken}`)
      .send({
        name: 'Apex Industrial Distributors',
        slug: 'apex-industrial',
        gstin: '27AAACA1234A1Z5',
        owner: {
          fullName: 'Apex Owner',
          email: 'owner@apex-ind.test',
          phone: '+919111111125',
          password: 'ApexOwner!2026#Secure',
        },
      })
      .expect(201);
    tenantId = tenantRes.body.tenant.id;

    const distLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@apex-ind.test', password: 'ApexOwner!2026#Secure' })
      .expect(200);
    distToken = distLogin.body.accessToken;

    const dealerRes = await request(app)
      .post('/api/v1/dealers')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        dealerCode: 'APEX-DLR-01',
        businessName: 'Metro Hardware & Electricals',
        gstin: '27BBBBB5678B1Z2',
        email: 'metro@dealer.test',
        phone: '+919222222235',
        creditLimit: 500000,
      })
      .expect(201);
    dealerId = dealerRes.body.data.id;

    const dealerHash = await hashPassword('MetroDealer!2026#Secure', 4);
    const du = await db.query<{ id: string }>(
      `INSERT INTO users (email, full_name, phone, password_hash, is_super_admin, status)
       VALUES ('metro@dealer.test', 'Metro Buyer', '+919222222235', $1, FALSE, 'active')
       RETURNING id`,
      [dealerHash]
    );
    await db.query(
      `INSERT INTO tenant_memberships (tenant_id, user_id, role, dealer_id, status)
       VALUES ($1, $2, 'DEALER', $3, 'active')`,
      [tenantId, du.rows[0]!.id, dealerId]
    );

    const dLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'metro@dealer.test', password: 'MetroDealer!2026#Secure' })
      .expect(200);
    dealerToken = dLogin.body.accessToken;

    const prod = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        sku: 'APX-CBL-90',
        name: 'Copper Cable Roll 90m',
        category: 'Wires & Cables',
        basePrice: 1000,
        gstRate: 18,
        hsnCode: '85444999',
        initialStock: 20,
        reorderThreshold: 5,
      })
      .expect(201);
    productId = prod.body.data.id;
  });

  afterAll(async () => {
    await db.close();
  });

  it('executes the complete 12-step B2B ordering, partial approval, GST PDF invoicing, payment, dispatch, delivery & return workflow', async () => {
    // Steps 1–4: Dealer browses catalogue & submits order for 8 units (1000 * 8 + 18% GST = 9440)
    const submitRes = await request(app)
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${dealerToken}`)
      .send({ items: [{ productId, quantity: 8 }] })
      .expect(201);

    const orderId = submitRes.body.data.id as string;
    const orderItemId = submitRes.body.data.items[0].id as string;
    expect(submitRes.body.data.status).toBe('SUBMITTED');
    expect(submitRes.body.data.payment_status).toBe('UNPAID');

    // Step 5: Distributor receives incoming order notification
    const distNotifs = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);
    expect(
      distNotifs.body.data.some(
        (n: { type: string; entity_id: string }) =>
          n.type === 'ORDER_SUBMITTED' && n.entity_id === orderId
      )
    ).toBe(true);

    // Step 6: Distributor checks stock availability
    const stockCheck = await request(app)
      .get(`/api/v1/orders/${orderId}/stock-check`)
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);
    expect(stockCheck.body.data.canApproveFully).toBe(true);
    expect(stockCheck.body.data.lines[0].availableStock).toBe(20);

    // Steps 7 & 8: Distributor PARTIALLY APPROVES 6 of 8 units -> atomically reserves 6
    // 6 * 1000 = 6000 subtotal + 9% CGST (540) + 9% SGST (540) = 7080 grand_total
    const reviewRes = await request(app)
      .post(`/api/v1/orders/${orderId}/review`)
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        decision: 'PARTIALLY_APPROVE',
        reason: 'Approving 6 units immediately',
        approvedItems: [{ orderItemId, approvedQty: 6 }],
      })
      .expect(200);

    expect(reviewRes.body.data.status).toBe('PARTIALLY_APPROVED');
    expect(Number(reviewRes.body.data.subtotal)).toBe(6000);
    expect(Number(reviewRes.body.data.cgst_total)).toBe(540);
    expect(Number(reviewRes.body.data.sgst_total)).toBe(540);
    expect(Number(reviewRes.body.data.grand_total)).toBe(7080);

    const invCheck = await request(app)
      .get('/api/v1/inventory?search=APX-CBL-90')
      .set('Authorization', `Bearer ${distToken}`)
      .expect(200);
    expect(invCheck.body.data[0]).toMatchObject({
      totalStock: 20,
      reservedStock: 6,
      availableStock: 14,
    });

    // Step 9: Generate GST Invoice -> MUST stay UNPAID and MUST NOT mark order as PAID!
    const invRes = await request(app)
      .post(`/api/v1/orders/${orderId}/invoices`)
      .set('Authorization', `Bearer ${distToken}`)
      .send({ dueDays: 30 })
      .expect(201);

    const invoiceId = invRes.body.data.id as string;
    expect(invRes.body.data.payment_status).toBe('UNPAID');
    expect(Number(invRes.body.data.grand_total)).toBe(7080);

    const trackingAfterInvoice = await request(app)
      .get(`/api/v1/orders/${orderId}/tracking`)
      .set('Authorization', `Bearer ${dealerToken}`)
      .expect(200);
    expect(trackingAfterInvoice.body.data.order.payment_status).toBe('UNPAID');

    // Verify Dealer outstanding balance increased to 7080
    const bal1 = await request(app)
      .get(`/api/v1/dealers/${dealerId}/balance`)
      .set('Authorization', `Bearer ${dealerToken}`)
      .expect(200);
    expect(bal1.body.data.currentOutstanding).toBe(7080);

    // Download binary PDF GST invoice
    const pdfRes = await request(app)
      .get(`/api/v1/invoices/${invoiceId}/pdf`)
      .set('Authorization', `Bearer ${dealerToken}`)
      .expect(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.isBuffer(pdfRes.body)).toBe(true);
    expect(pdfRes.body.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // Security check: Payment endpoint rejects raw card details (NEVER store payment card details!)
    await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        dealerId,
        invoiceId,
        amount: 3000,
        paymentMode: 'UPI',
        cardNumber: '4111111111111111',
      })
      .expect(400);

    // Step 10: Partial UPI payment (3080) + Credit terms record (pending) + Final Bank Transfer (4000)
    await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        dealerId,
        invoiceId,
        amount: 3080,
        paymentMode: 'UPI',
        referenceNumber: 'UPI-REF-001',
      })
      .expect(201);

    // Credit terms record stays PENDING and does NOT reduce balance or mark invoice PAID
    const creditRec = await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        dealerId,
        invoiceId,
        amount: 4000,
        paymentMode: 'CREDIT',
        notes: '30-day credit terms',
      })
      .expect(201);
    expect(creditRec.body.data.status).toBe('PENDING');

    const balMid = await request(app)
      .get(`/api/v1/dealers/${dealerId}/balance`)
      .set('Authorization', `Bearer ${dealerToken}`)
      .expect(200);
    expect(balMid.body.data.currentOutstanding).toBe(4000);

    // Settle remaining 4000 via BANK_TRANSFER -> invoice & order become PAID, outstanding = 0
    await request(app)
      .post('/api/v1/payments')
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        dealerId,
        invoiceId,
        amount: 4000,
        paymentMode: 'BANK_TRANSFER',
        referenceNumber: 'UTR-99887766',
      })
      .expect(201);

    const balPaid = await request(app)
      .get(`/api/v1/dealers/${dealerId}/balance`)
      .set('Authorization', `Bearer ${dealerToken}`)
      .expect(200);
    expect(balPaid.body.data.currentOutstanding).toBe(0);

    // Step 11: Dispatch all 6 approved units in 2 partial shipments (4 + 2) and mark DELIVERED
    const ful1 = await request(app)
      .post(`/api/v1/orders/${orderId}/fulfilments`)
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        carrierName: 'Delhivery B2B',
        trackingNumber: 'DLV-101',
        items: [{ orderItemId, quantity: 4 }],
      })
      .expect(201);
    expect(ful1.body.data.orderStatus).toBe('PARTIALLY_FULFILLED');

    const ful2 = await request(app)
      .post(`/api/v1/orders/${orderId}/fulfilments`)
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        carrierName: 'Delhivery B2B',
        trackingNumber: 'DLV-102',
        items: [{ orderItemId, quantity: 2 }],
      })
      .expect(201);
    expect(ful2.body.data.orderStatus).toBe('FULFILLED');

    await request(app)
      .patch(`/api/v1/fulfilments/${ful2.body.data.fulfilment.id}/status`)
      .set('Authorization', `Bearer ${distToken}`)
      .send({ status: 'DELIVERED', notes: 'Signed by store manager' })
      .expect(200);

    // Process a dealer return of 1 unit -> stock total +1, returned +1
    await request(app)
      .post(`/api/v1/orders/${orderId}/returns`)
      .set('Authorization', `Bearer ${distToken}`)
      .send({
        orderItemId,
        quantity: 1,
        isDamaged: false,
        reason: 'Excess quantity returned unopened',
      })
      .expect(201);

    // Step 12: Dealer views complete order tracking, delivery status, history, invoices, payments & returns
    const finalTracking = await request(app)
      .get(`/api/v1/orders/${orderId}/tracking`)
      .set('Authorization', `Bearer ${dealerToken}`)
      .expect(200);

    expect(finalTracking.body.data.order.status).toBe('FULFILLED');
    expect(finalTracking.body.data.order.payment_status).toBe('PAID');
    expect(finalTracking.body.data.fulfilments).toHaveLength(2);
    expect(finalTracking.body.data.invoices).toHaveLength(1);
    expect(finalTracking.body.data.payments).toHaveLength(3);
    expect(finalTracking.body.data.returns).toHaveLength(1);

    const historyStates = (
      finalTracking.body.data.statusHistory as Array<{ to_status: string }>
    ).map((h) => h.to_status);
    expect(historyStates).toEqual(
      expect.arrayContaining([
        'SUBMITTED',
        'PARTIALLY_APPROVED',
        'PARTIALLY_FULFILLED',
        'FULFILLED',
        'SHIPMENT_DELIVERED',
        'RETURN_PROCESSED',
      ])
    );
  });
});
