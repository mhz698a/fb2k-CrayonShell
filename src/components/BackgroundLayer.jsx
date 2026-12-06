import { useEffect, useState } from 'react';
import {
    normalizeBackgroundImageSource,
    normalizeBackgroundPresentation
} from '../features/backgrounds/backgroundPresentation.js';
import '../styles/background-layer.css';

export default function BackgroundLayer({
    src = '',
    presentation = undefined
}) {
    const settings = normalizeBackgroundPresentation(presentation);
    const imageSource = settings.enabled ? normalizeBackgroundImageSource(src) : '';
    const [currentImage, setCurrentImage] = useState(null);
    const [incomingImage, setIncomingImage] = useState(null);

    useEffect(() => {
        if (!imageSource) {
            setCurrentImage(null);
            setIncomingImage(null);
            return;
        }

        if (currentImage?.src === imageSource) {
            setIncomingImage(null);
            return;
        }

        setIncomingImage((current) => (
            current?.src === imageSource
                ? current
                : { src: imageSource, ready: false }
        ));
    }, [imageSource, currentImage?.src]);

    const handleIncomingLoad = (loadedSource) => {
        setIncomingImage((current) => (
            current?.src === loadedSource
                ? { ...current, ready: true }
                : current
        ));
    };

    const handleIncomingError = (failedSource) => {
        setIncomingImage((current) => (
            current?.src === failedSource ? null : current
        ));
    };

    const finishIncomingTransition = (event, loadedSource) => {
        if (event.animationName !== 'background-image-enter') return;
        if (incomingImage?.src !== loadedSource || !incomingImage.ready) return;
        setCurrentImage(incomingImage);
        setIncomingImage(null);
    };

    const blurScale = settings.blur > 0 && settings.fit === 'cover' ? 1.04 : 1;
    const layerStyle = {
        '--background-image-fit': settings.fit,
        '--background-image-position': settings.position.x + '% ' + settings.position.y + '%',
        '--background-image-transform-origin': settings.position.x + '% ' + settings.position.y + '%',
        '--background-image-opacity': String(settings.opacity),
        '--background-image-blur': settings.blur + 'px',
        '--background-image-scale': String(settings.zoom * blurScale),
        '--background-overlay-opacity': String(settings.overlayOpacity)
    };

    return (
        <div className="background-layer" style={layerStyle} aria-hidden="true">
            {currentImage && (
                <img
                    className={'background-layer__image'
                        + (incomingImage?.ready ? ' is-exiting' : ' is-current')}
                    src={currentImage.src}
                    alt=""
                    draggable="false"
                />
            )}
            {incomingImage && (
                <img
                    key={incomingImage.src}
                    className={'background-layer__image is-incoming'
                        + (incomingImage.ready ? ' is-ready' : '')}
                    src={incomingImage.src}
                    alt=""
                    draggable="false"
                    onLoad={() => handleIncomingLoad(incomingImage.src)}
                    onError={() => handleIncomingError(incomingImage.src)}
                    onAnimationEnd={(event) => finishIncomingTransition(event, incomingImage.src)}
                />
            )}
            <div className="background-layer__overlay" />
        </div>
    );
}
