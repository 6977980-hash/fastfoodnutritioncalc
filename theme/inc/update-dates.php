<?php
/**
 * "Last modified" dates that follow the nutrition data.
 *
 * Item, meal, compare and calculator pages print numbers straight from the
 * datasets, so a corrected value changes the page without WordPress noticing:
 * post_modified, and with it the sitemap and the structured data, stayed on
 * the day the page was created (Dec 2026 audit).
 *
 * assets/generated/item-dates.json holds, per item, the day one of its
 * nutrition values last changed (scripts/build-item-dates.js; a check that
 * finds nothing to correct does not move it). A page's date is the newer of
 * its own post_modified and the items it shows. Nothing here changes which
 * pages are listed, their URLs, canonicals or robots.
 *
 * @package FastFoodNutritionCalculators
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** @return array<string,array<string,string>> brand => item id => "hash YYYY-MM-DD". */
function ffnc_item_dates() {
	static $dates = null;
	if ( null === $dates ) {
		$file  = FFNC_DIR . '/assets/generated/item-dates.json';
		$dates = file_exists( $file ) ? json_decode( (string) file_get_contents( $file ), true ) : array(); // phpcs:ignore WordPress.WP.AlternativeFunctions
		$dates = is_array( $dates ) ? $dates : array();
	}
	return $dates;
}

/** Day an item's values last changed (YYYY-MM-DD), or ''. */
function ffnc_item_changed( $brand, $item_id ) {
	$dates = ffnc_item_dates();
	return isset( $dates[ $brand ][ $item_id ] ) ? substr( $dates[ $brand ][ $item_id ], -10 ) : '';
}

/** Newest day of all items of one brand, or of every brand for ''. */
function ffnc_brand_changed( $brand = '' ) {
	$max = '';
	foreach ( ffnc_item_dates() as $slug => $items ) {
		if ( '' === $brand || $slug === $brand ) {
			foreach ( $items as $entry ) {
				$max = max( $max, substr( $entry, -10 ) );
			}
		}
	}
	return $max;
}

/** Newest entry of the public change log for one brand (all brands for ''), or ''. */
function ffnc_changelog_latest( $brand = '' ) {
	foreach ( ffnc_menu_changes() as $row ) { // Newest first.
		if ( '' === $brand || $row['brand']['slug'] === $brand ) {
			return $row['date'];
		}
	}
	return '';
}

/** Day the data shown on a page last changed (YYYY-MM-DD), or ''. */
function ffnc_page_data_date( $post_id ) {
	$key  = ffnc_generated_key( $post_id );
	$kind = (string) strtok( $key, ':' );
	$rest = (string) substr( $key, strlen( $kind ) + 1 );
	$date = '';
	if ( 'item' === $kind ) {
		$r = ffnc_resolve_item_key( $rest );
		foreach ( $r ? $r['group']['items'] : array() as $item ) {
			$date = max( $date, ffnc_item_changed( $r['brand'], $item['id'] ) );
		}
		return $date;
	}
	if ( 'meal' === $kind ) {
		$meal = ffnc_resolve_meal( $rest );
		foreach ( $meal ? $meal['sets'] : array() as $set ) {
			foreach ( $set['items'] as $item ) {
				$date = max( $date, ffnc_item_changed( $meal['brand'], $item['id'] ) );
			}
		}
		return $date;
	}
	if ( 'compare' === $kind ) {
		$c = ffnc_comparison( $rest );
		return $c ? max( ffnc_item_changed( $c['a']['brand'], $c['a']['item']['id'] ), ffnc_item_changed( $c['b']['brand'], $c['b']['item']['id'] ) ) : '';
	}
	$path = (string) get_page_uri( $post_id );
	if ( 'menu-changes' === $path ) {
		return ffnc_changelog_latest();
	}
	if ( 'fast-food-nutrition-report' === $path ) {
		return ffnc_brand_changed();
	}
	$brand = ffnc_get_page_brand_slug( $post_id );
	return $brand ? max( ffnc_brand_changed( $brand ), ffnc_changelog_latest( $brand ) ) : '';
}

/**
 * When a page last changed, counting its data, as a GMT timestamp.
 *
 * @param int $post_id Post id.
 * @return int
 */
function ffnc_page_modified_time( $post_id ) {
	static $cache = array();
	$post_id = (int) $post_id;
	if ( ! isset( $cache[ $post_id ] ) ) {
		$time = (int) get_post_modified_time( 'U', true, $post_id );
		$data = 'page' === get_post_type( $post_id ) ? ffnc_page_data_date( $post_id ) : '';
		$cache[ $post_id ] = max( $time, $data ? min( time(), (int) strtotime( $data . ' 00:00:00 UTC' ) ) : 0 );
	}
	return $cache[ $post_id ];
}

/* Rank Math's sitemap (after the filters that leave noindex pages out). */
add_filter( 'rank_math/sitemap/entry', function ( $url, $type, $object ) {
	if ( is_array( $url ) && 'post' === $type && $object && isset( $object->ID ) && 'page' === get_post_type( $object->ID ) ) {
		$time = ffnc_page_modified_time( $object->ID );
		if ( empty( $url['mod'] ) || $time > (int) strtotime( $url['mod'] . ' UTC' ) ) {
			$url['mod'] = gmdate( 'Y-m-d H:i:s', $time );
		}
	}
	return $url;
}, 20, 3 );

/* Core's sitemap, used when Rank Math is off. */
add_filter( 'wp_sitemaps_posts_entry', function ( $entry, $post ) {
	$entry['lastmod'] = gmdate( 'c', ffnc_page_modified_time( $post->ID ) );
	return $entry;
}, 20, 2 );

/** Replace older dateModified values anywhere in a JSON-LD graph. */
function ffnc_refresh_date_modified( $data, $time ) {
	foreach ( $data as $k => $v ) {
		if ( is_array( $v ) ) {
			$data[ $k ] = ffnc_refresh_date_modified( $v, $time );
		} elseif ( 'dateModified' === $k && is_string( $v ) && (int) strtotime( $v ) < $time ) {
			$data[ $k ] = gmdate( 'c', $time );
		}
	}
	return $data;
}
add_filter( 'rank_math/json_ld', function ( $data ) {
	return is_array( $data ) && is_singular( 'page' ) ? ffnc_refresh_date_modified( $data, ffnc_page_modified_time( get_queried_object_id() ) ) : $data;
}, PHP_INT_MAX ); // After the ffnc-seo-fixes plugin has added its calculator entry.

/* Open Graph: og:updated_time and article:modified_time. */
foreach ( array( 'og_updated_time', 'article_modified_time' ) as $ffnc_og_tag ) {
	add_filter( 'rank_math/opengraph/facebook/' . $ffnc_og_tag, function ( $value ) {
		if ( ! $value || ! is_singular( 'page' ) ) {
			return $value;
		}
		$time = ffnc_page_modified_time( get_queried_object_id() );
		return (int) strtotime( $value ) < $time ? gmdate( 'c', $time ) : $value;
	}, 99 );
}

/** Drop Rank Math's stored sitemap so it is built again on the next request. */
function ffnc_clear_sitemap_cache() {
	if ( class_exists( '\RankMath\Sitemap\Cache' ) && method_exists( '\RankMath\Sitemap\Cache', 'invalidate_storage' ) ) {
		\RankMath\Sitemap\Cache::invalidate_storage();
	}
}
