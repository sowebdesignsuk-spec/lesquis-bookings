/** WordPress snippet that asks for the booking reference at bait-shop checkout. */
export const WORDPRESS_SNIPPET = `<?php
/**
 * Les Quis Bookings: ask for the booking reference at bait-shop checkout,
 * so bait orders are matched to the right holiday automatically.
 * Works with the block checkout (WooCommerce 8.9+) and the classic checkout.
 * Add with the Code Snippets plugin (Run everywhere) or a small custom plugin.
 */

// Block checkout
add_action( 'woocommerce_init', function () {
    if ( function_exists( 'woocommerce_register_additional_checkout_field' ) ) {
        woocommerce_register_additional_checkout_field( array(
            'id'       => 'lesquis/booking-reference',
            'label'    => 'Les Quis booking reference (e.g. LQ27-AB12)',
            'location' => 'order',
            'type'     => 'text',
            'required' => false,
        ) );
    }
} );
// Copy it somewhere the order webhook includes.
add_action( 'woocommerce_set_additional_field_value', function ( $key, $value, $group, $wc_object ) {
    if ( 'lesquis/booking-reference' === $key && $wc_object instanceof WC_Order ) {
        $wc_object->update_meta_data( 'lq_booking_reference', strtoupper( sanitize_text_field( $value ) ) );
    }
}, 10, 4 );

// Classic checkout
add_filter( 'woocommerce_checkout_fields', function ( $fields ) {
    $fields['order']['lq_booking_reference'] = array(
        'type'        => 'text',
        'label'       => 'Les Quis booking reference',
        'placeholder' => 'e.g. LQ27-AB12',
        'required'    => false,
        'priority'    => 5,
    );
    return $fields;
} );
add_action( 'woocommerce_checkout_create_order', function ( $order ) {
    if ( ! empty( $_POST['lq_booking_reference'] ) ) {
        $order->update_meta_data( 'lq_booking_reference', strtoupper( sanitize_text_field( wp_unslash( $_POST['lq_booking_reference'] ) ) ) );
    }
} );
`;
