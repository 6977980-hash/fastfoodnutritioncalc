<?php
/**
 * Small front-end fixes (moved here from the FFNC Site Fixes plugin).
 *
 * @package FastFoodNutritionCalculators
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// Stop printing the WordPress version in the page source and feeds.
remove_action( 'wp_head', 'wp_generator' );
add_filter( 'the_generator', '__return_empty_string' );

// Remove the ?ver=x.y.z WordPress version from core script and style URLs.
function ffnc_strip_wp_version( $src ) {
	if ( $src && strpos( $src, 'ver=' . get_bloginfo( 'version' ) ) !== false ) {
		$src = remove_query_arg( 'ver', $src );
	}
	return $src;
}
add_filter( 'style_loader_src', 'ffnc_strip_wp_version', 9999 );
add_filter( 'script_loader_src', 'ffnc_strip_wp_version', 9999 );

// Google Analytics 4 (gtag.js), printed early in <head> on every front-end page.
define( 'FFNC_GA4_ID', 'G-JQ63P6W18R' );

function ffnc_google_analytics() {
	if ( is_admin() || is_customize_preview() ) {
		return;
	}
	?>
<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=<?php echo esc_attr( FFNC_GA4_ID ); ?>"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());

  // Order and day links keep the visitor's items in the URL (?o=, ?d=, ?t=,
  // ?deal=). Those stay out of Analytics; campaign tags (utm_*) are kept.
  function ffncCleanUrl(u) {
    try {
      var x = new URL(u);
      if (x.host === location.host) {
        ['o', 'd', 't', 'deal'].forEach(function (k) { x.searchParams.delete(k); });
      }
      return x.href;
    } catch (e) { return u; }
  }
  gtag('config', '<?php echo esc_js( FFNC_GA4_ID ); ?>', {
    page_location: ffncCleanUrl(location.href),
    page_referrer: ffncCleanUrl(document.referrer)
  });
</script>
	<?php
}
add_action( 'wp_head', 'ffnc_google_analytics', 0 );

/**
 * Purge the page cache once when the year changes, so cached pages do not
 * keep last year's copyright line in the footer. Same UTC year as footer.php.
 */
function ffnc_purge_cache_on_new_year() {
	$year = gmdate( 'Y' );
	if ( get_option( 'ffnc_cache_year' ) === $year ) {
		return;
	}
	update_option( 'ffnc_cache_year', $year );
	do_action( 'litespeed_purge_all' ); // LiteSpeed Cache, if active.
}
add_action( 'init', 'ffnc_purge_cache_on_new_year' );
