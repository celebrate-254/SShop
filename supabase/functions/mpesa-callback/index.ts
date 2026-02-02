import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const callbackData = await req.json();
    console.log("=== M-Pesa Callback ===");
    console.log(JSON.stringify(callbackData, null, 2));

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    
    if (!supabaseUrl || !supabaseKey) {
      console.error("Missing Supabase config");
      return new Response(JSON.stringify({ ResultCode: 0, ResultDesc: "Accepted" }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(supabaseUrl, supabaseKey);
    const body = callbackData.Body?.stkCallback;
    
    if (!body) {
      console.error("Invalid callback format");
      return new Response(JSON.stringify({ ResultCode: 0, ResultDesc: "Accepted" }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    const checkoutRequestId = body.CheckoutRequestID;
    const resultCode = body.ResultCode;
    const resultDesc = body.ResultDesc;

    console.log(`Processing: ${checkoutRequestId}, Result: ${resultCode}`);

    // Find order
    const { data: order, error: orderError } = await supabase
      .from("orders")
      .select("id, order_number")
      .eq("mpesa_checkout_request_id", checkoutRequestId)
      .single();

    if (orderError || !order) {
      console.error("Order not found:", checkoutRequestId);
      return new Response(JSON.stringify({ ResultCode: 0, ResultDesc: "Accepted" }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (resultCode === 0) {
      // Payment successful
      const metadata = body.CallbackMetadata?.Item || [];
      const receiptNumber = metadata.find((i: { Name: string; Value?: string }) => i.Name === "MpesaReceiptNumber")?.Value;

      console.log(`Payment success! Receipt: ${receiptNumber}`);

      await supabase
        .from("orders")
        .update({
          payment_status: "completed",
          status: "paid",
          mpesa_receipt_number: receiptNumber,
          notes: `Payment completed. Receipt: ${receiptNumber}`,
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id);
    } else {
      // Payment failed
      console.log(`Payment failed: ${resultDesc}`);
      
      await supabase
        .from("orders")
        .update({
          payment_status: "failed",
          notes: `Payment failed: ${resultDesc}`,
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id);
    }

    return new Response(JSON.stringify({ ResultCode: 0, ResultDesc: "Accepted" }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Callback error:", error);
    return new Response(JSON.stringify({ ResultCode: 0, ResultDesc: "Accepted" }), {
      headers: { "Content-Type": "application/json" },
    });
  }
});
