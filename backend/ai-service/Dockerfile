FROM python:3.11-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 HF_HOME=/models
COPY requirements.txt .
# CPU-only PyTorch keeps the image small; remove the first line for GPU hosts.
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir -r requirements.txt
# Download both local model weights at build time so the first request is fast.
RUN python -c "from transformers import CLIPModel, CLIPProcessor, YolosForObjectDetection, YolosImageProcessor; m='openai/clip-vit-base-patch32'; CLIPModel.from_pretrained(m); CLIPProcessor.from_pretrained(m); d='hustvl/yolos-small'; YolosForObjectDetection.from_pretrained(d); YolosImageProcessor.from_pretrained(d)"
COPY main.py .
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
