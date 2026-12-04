import './InputLine.css';

function InputLine({ value, onChange, placeholder, type = '', accept, id, disabled = false }) {

    const shouldUseValueProp = type !== 'file';

    return (
        <div className="input-line">
            <input
                id={id}
                type={type}
                value={shouldUseValueProp ? value : undefined}
                onChange={onChange}
                placeholder={placeholder}
                accept={accept}
                disabled={disabled}
                />
        </div>
    );
}

export default InputLine;
