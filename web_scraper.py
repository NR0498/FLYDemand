import trafilatura
import logging
import time
import random
from urllib.parse import urljoin, urlparse

def get_website_text_content(url: str) -> str:
    """
    This function takes a url and returns the main text content of the website.
    The text content is extracted using trafilatura and easier to understand.
    The results is not directly readable, better to be summarized by LLM before consume
    by the user.

    Some common website to crawl information from:
    Travel sites: https://www.skyscanner.com.au, https://www.expedia.com.au, https://www.webjet.com.au
    """
    try:
        # Add delay to be respectful to websites
        time.sleep(random.uniform(1, 3))
        
        # Send a request to the website
        downloaded = trafilatura.fetch_url(url)
        if downloaded is None:
            logging.warning(f"Could not fetch content from {url}")
            return ""
        
        text = trafilatura.extract(downloaded)
        if text is None:
            logging.warning(f"Could not extract text from {url}")
            return ""
        
        return text
        
    except Exception as e:
        logging.error(f"Error scraping {url}: {str(e)}")
        return ""

def extract_flight_info_from_text(text, origin, destination):
    """
    Extract flight information from scraped text content
    This is a helper function for parsing flight data
    """
    try:
        flight_info = {
            'origin': origin,
            'destination': destination,
            'prices': [],
            'airlines': [],
            'times': []
        }
        
        # Basic extraction logic
        # In a real implementation, this would be much more sophisticated
        # with proper regex patterns and data validation
        
        lines = text.split('\n')
        for line in lines:
            line = line.strip().lower()
            
            # Look for price patterns
            if '$' in line and any(char.isdigit() for char in line):
                flight_info['prices'].append(line)
            
            # Look for airline names
            airlines = ['qantas', 'virgin', 'jetstar', 'tigerair', 'rex']
            for airline in airlines:
                if airline in line:
                    flight_info['airlines'].append(airline.title())
        
        return flight_info
        
    except Exception as e:
        logging.error(f"Error extracting flight info: {str(e)}")
        return None

def validate_url(url):
    """
    Validate if URL is safe to scrape
    """
    try:
        parsed = urlparse(url)
        
        # Only allow HTTPS URLs
        if parsed.scheme != 'https':
            return False
        
        # Allow common travel sites
        allowed_domains = [
            'skyscanner.com.au',
            'expedia.com.au', 
            'webjet.com.au',
            'kayak.com.au',
            'momondo.com.au'
        ]
        
        domain = parsed.netloc.lower()
        return any(allowed in domain for allowed in allowed_domains)
        
    except Exception as e:
        logging.error(f"Error validating URL {url}: {str(e)}")
        return False

def scrape_multiple_sources(origin, destination, max_sources=3):
    """
    Scrape flight information from multiple travel websites
    """
    try:
        all_content = []
        
        # List of travel websites to scrape
        base_urls = [
            f"https://www.skyscanner.com.au/transport/flights/{origin.lower()}/{destination.lower()}/",
            f"https://www.expedia.com.au/Flights-Search?trip=oneway&leg1=from:{origin},to:{destination}",
            f"https://www.webjet.com.au/flights/search/oneway/{origin}/{destination}"
        ]
        
        for i, url in enumerate(base_urls[:max_sources]):
            if validate_url(url):
                content = get_website_text_content(url)
                if content:
                    all_content.append({
                        'url': url,
                        'content': content,
                        'source': f"source_{i+1}"
                    })
            
            # Add delay between requests
            time.sleep(random.uniform(2, 5))
        
        return all_content
        
    except Exception as e:
        logging.error(f"Error scraping multiple sources: {str(e)}")
        return []
