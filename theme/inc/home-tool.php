<?php
/**
 * Homepage "Build your meal" tool: markup and configuration.
 *
 * Only the shell is printed here. assets/js/home-calc.js loads the calculator
 * engine and one restaurant's dataset after the visitor picks a restaurant,
 * so the homepage itself stays light.
 *
 * @package FastFoodNutritionCalculators
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Everything home-calc.js needs: script and data URLs, quick picks and meals.
 *
 * @return array
 */
function ffnc_home_tool_config() {
	$catalog = ffnc_page_catalog();
	$brands  = array();
	foreach ( ffnc_get_live_brands() as $slug => $brand ) {
		$file = FFNC_DIR . '/assets/data/' . $slug . '.json';
		if ( ! is_readable( $file ) ) {
			continue;
		}
		$brands[ $slug ] = array(
			'name'    => $brand['name'],
			'url'     => home_url( $brand['url'] ),
			// Dataset changes ship without a theme version bump, so version by file.
			'data'    => FFNC_URI . '/assets/data/' . $slug . '.json?v=' . substr( md5_file( $file ), 0, 8 ),
			'popular' => isset( $catalog['popular'][ $slug ] ) ? $catalog['popular'][ $slug ] : array(),
		);
		$meals = ffnc_brand_meals( $slug );
		if ( $meals ) {
			$brands[ $slug ]['meals'] = $meals;
		}
	}
	return array(
		'engine' => FFNC_URI . '/assets/js/calculator.js?ver=' . FFNC_VERSION,
		'brands' => $brands,
	);
}

/** Print the tool. */
function ffnc_home_tool() {
	$config = ffnc_home_tool_config();
	$names  = wp_list_pluck( $config['brands'], 'name' );
	natcasesort( $names );
	$quick  = array_intersect( array( 'mcdonalds', 'chick-fil-a', 'dunkin', 'kfc', 'taco-bell', 'popeyes' ), array_keys( $names ) );
	$rows   = array(
		'protein' => array( __( 'Protein', 'ffnc' ), '0g' ),
		'carbs'   => array( __( 'Carbs', 'ffnc' ), '0g' ),
		'fat'     => array( __( 'Fat', 'ffnc' ), '0g' ),
		'sodium'  => array( __( 'Sodium', 'ffnc' ), '0mg' ),
	);
	?>
	<div class="ffnc-home-tool" id="ffnc-home-tool" role="region" aria-labelledby="ffnc-home-tool-title">
		<script type="application/json" class="ffnc-home-config"><?php echo wp_json_encode( $config, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP ); ?></script>
		<div class="ffnc-ht-col">
			<div class="ffnc-ht-pick">
				<h2 id="ffnc-home-tool-title"><?php esc_html_e( 'Build your meal', 'ffnc' ); ?></h2>
				<label class="ffnc-ht-label" for="ffnc-ht-brand"><?php esc_html_e( 'Restaurant', 'ffnc' ); ?></label>
				<select id="ffnc-ht-brand" autocomplete="off">
					<option value=""><?php esc_html_e( 'Choose a restaurant', 'ffnc' ); ?></option>
					<?php foreach ( $names as $slug => $name ) : ?>
						<option value="<?php echo esc_attr( $slug ); ?>"><?php echo esc_html( $name ); ?></option>
					<?php endforeach; ?>
				</select>
				<div class="ffnc-ht-chips" role="group" aria-label="<?php esc_attr_e( 'Quick restaurant choices', 'ffnc' ); ?>">
					<?php foreach ( $quick as $slug ) : ?>
						<button type="button" data-brand="<?php echo esc_attr( $slug ); ?>" aria-pressed="false"><?php echo esc_html( $names[ $slug ] ); ?></button>
					<?php endforeach; ?>
				</div>
				<label class="ffnc-ht-label" for="ffnc-ht-order"><?php esc_html_e( 'Search an item or type your whole order', 'ffnc' ); ?></label>
				<div class="ffnc-ht-search">
					<input type="text" id="ffnc-ht-order" placeholder="<?php esc_attr_e( 'Choose a restaurant first', 'ffnc' ); ?>" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="ffnc-ht-hits" disabled>
					<button type="button" class="ffnc-btn ffnc-btn-solid" id="ffnc-ht-go" disabled><?php echo wp_kses( __( 'Add<span> to meal</span>', 'ffnc' ), array( 'span' => array() ) ); ?></button>
					<div class="ffnc-ht-hits" id="ffnc-ht-hits" role="listbox" aria-label="<?php esc_attr_e( 'Matching menu items', 'ffnc' ); ?>" hidden></div>
				</div>
				<div class="ffnc-ask-result" id="ffnc-ht-result" aria-live="polite"></div>
				<noscript><p><?php esc_html_e( 'This tool needs JavaScript. Every restaurant calculator page below also has a full nutrition table that works without it.', 'ffnc' ); ?></p></noscript>
			</div>
			<div class="ffnc-ht-popular" hidden>
				<h3><?php esc_html_e( 'Popular items', 'ffnc' ); ?></h3>
				<div class="ffnc-ht-grid"></div>
			</div>
		</div>
		<div class="ffnc-ht-col">
			<div class="ffnc-ht-total">
				<p class="ffnc-ht-cal"><strong data-total="calories">0</strong> <span><?php esc_html_e( 'calories', 'ffnc' ); ?></span></p>
				<dl>
					<?php foreach ( $rows as $key => $row ) : ?>
						<div><dt><?php echo esc_html( $row[0] ); ?></dt><dd data-total="<?php echo esc_attr( $key ); ?>"><?php echo esc_html( $row[1] ); ?></dd></div>
					<?php endforeach; ?>
				</dl>
				<p class="ffnc-ht-status" role="status"><?php esc_html_e( 'Your meal total appears here as you add items.', 'ffnc' ); ?></p>
			</div>
			<div class="ffnc-ht-order" tabindex="-1" role="group" aria-label="<?php esc_attr_e( 'Your meal', 'ffnc' ); ?>" hidden>
				<ul class="ffnc-ht-lines"></ul>
				<p class="ffnc-order-addon-note" hidden></p>
				<div class="ffnc-ht-actions">
					<a class="ffnc-btn ffnc-btn-solid ffnc-ht-full" href="<?php echo esc_url( home_url( '/calculators/' ) ); ?>"></a>
					<button type="button" class="ffnc-ht-clear"><?php esc_html_e( 'Clear', 'ffnc' ); ?></button>
				</div>
				<p class="ffnc-ht-note"><?php esc_html_e( 'Your order goes with you, so you can add sauces, toppings and removals there.', 'ffnc' ); ?></p>
			</div>
			<p class="ffnc-ht-source" hidden></p>
		</div>
	</div>
	<?php
}
